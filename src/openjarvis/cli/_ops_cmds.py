"""Consolidated CLI operational commands: workflow, auth, tunnel, gateway, tool."""

from __future__ import annotations

import os
import re
import shutil
import stat
import subprocess
import sys
from pathlib import Path

import click
from rich.console import Console
from rich.table import Table

from openjarvis.core.config import DEFAULT_CONFIG_DIR, DEFAULT_CONFIG_PATH

# ── jarvis workflow ───────────────────────────────────────────────────────────


@click.group()
def workflow() -> None:
    """Manage workflows — list, run, status."""


@workflow.command("list")
def list_workflows() -> None:
    """List available workflow definitions."""
    console = Console(stderr=True)
    try:
        from openjarvis.workflow.loader import discover_workflows

        workflows = discover_workflows()
        if not workflows:
            console.print("[dim]No workflows found.[/dim]")
            return
        table = Table(title="Workflows")
        table.add_column("Name", style="cyan")
        table.add_column("Nodes", style="green")
        for name, wf in workflows.items():
            table.add_row(name, str(len(wf.nodes) if hasattr(wf, "nodes") else "?"))
        console.print(table)
    except ImportError:
        console.print("[dim]No workflows found. Define workflows in TOML files.[/dim]")
    except Exception as exc:
        console.print(f"[red]Error: {exc}[/red]")


@workflow.command("run")
@click.argument("workflow_name")
@click.option("--input", "input_text", default=None, help="Input text for workflow.")
def workflow_run(workflow_name: str, input_text: str | None) -> None:
    """Run a workflow by name."""
    console = Console(stderr=True)
    console.print(f"[yellow]Running workflow: {workflow_name}[/yellow]")
    try:
        from openjarvis.workflow.loader import discover_workflows

        workflows = discover_workflows()
        if workflow_name not in workflows:
            console.print(f"[red]Workflow '{workflow_name}' not found.[/red]")
            return
        console.print(f"[green]Workflow '{workflow_name}' started.[/green]")
        console.print(
            "[dim]Note: Full workflow execution requires a running system.[/dim]"
        )
    except ImportError:
        console.print("[red]Workflow system not available.[/red]")
    except Exception as exc:
        console.print(f"[red]Error: {exc}[/red]")


@workflow.command("status")
def workflow_status() -> None:
    """Show status of running workflows."""
    console = Console(stderr=True)
    console.print("[dim]No workflows currently running.[/dim]")


# ── jarvis auth ───────────────────────────────────────────────────────────────


@click.group("auth")
def auth() -> None:
    """Manage API authentication keys."""


@auth.command("create-key")
def create_key() -> None:
    """Generate a new API key and store it in config."""
    from openjarvis.server.auth_middleware import generate_api_key

    key = generate_api_key()
    config_path = DEFAULT_CONFIG_PATH

    DEFAULT_CONFIG_DIR.mkdir(parents=True, exist_ok=True)

    if config_path.exists():
        content = config_path.read_text(encoding="utf-8")
    else:
        content = ""

    if "[server.auth]" in content:
        content = re.sub(
            r'(api_key\s*=\s*)"[^"]*"',
            f'\\1"{key}"',
            content,
        )
    else:
        content += f'\n[server.auth]\napi_key = "{key}"\n'

    config_path.write_text(content, encoding="utf-8")
    os.chmod(config_path, stat.S_IRUSR | stat.S_IWUSR)

    click.echo(f"API key generated: {key}")
    click.echo(f"Stored in: {config_path}")
    click.echo("File permissions set to 0600 (user-only read/write).")


@auth.command("revoke-key")
def revoke_key() -> None:
    """Revoke the current API key."""
    config_path = DEFAULT_CONFIG_PATH
    if not config_path.exists():
        click.echo("No config file found.")
        return

    content = config_path.read_text(encoding="utf-8")
    if "api_key" not in content:
        click.echo("No API key found in config.")
        return

    content = re.sub(r'api_key\s*=\s*"[^"]*"', 'api_key = ""', content)
    config_path.write_text(content, encoding="utf-8")
    click.echo("API key revoked.")


# ── jarvis tunnel ─────────────────────────────────────────────────────────────


@click.group("tunnel", invoke_without_command=True)
@click.option("--port", default=8000, help="Local port to tunnel.")
@click.pass_context
def tunnel(ctx: click.Context, port: int) -> None:
    """Start a Cloudflare tunnel or manage config."""
    if ctx.invoked_subcommand is not None:
        return
    if not shutil.which("cloudflared"):
        click.echo("Error: cloudflared is not installed.")
        click.echo(
            "Install it from: "
            "https://developers.cloudflare.com/"
            "cloudflare-one/connections/"
            "connect-networks/downloads/"
        )
        sys.exit(1)

    click.echo(f"Starting Cloudflare tunnel to localhost:{port}...")
    click.echo("Press Ctrl+C to stop.\n")

    try:
        subprocess.run(
            [
                "cloudflared",
                "tunnel",
                "--url",
                f"http://localhost:{port}",
            ],
            check=True,
        )
    except KeyboardInterrupt:
        click.echo("\nTunnel stopped.")
    except subprocess.CalledProcessError as exc:
        click.echo(f"Tunnel failed: {exc}")
        sys.exit(1)


@tunnel.command("status")
def tunnel_status() -> None:
    """Show current tunnel configuration."""
    config_path = DEFAULT_CONFIG_PATH
    if not config_path.exists():
        click.echo("No config file found.")
        return

    content = config_path.read_text(encoding="utf-8")
    if "public_url" in content:
        for line in content.splitlines():
            if "public_url" in line:
                click.echo(f"Configured tunnel URL: {line.split('=', 1)[1].strip()}")
                return
    click.echo("No tunnel URL configured.")

    if shutil.which("cloudflared"):
        click.echo("cloudflared: installed")
    else:
        click.echo("cloudflared: not installed")


# ── jarvis gateway ────────────────────────────────────────────────────────────


@click.group()
def gateway() -> None:
    """Manage the OpenJarvis multi-channel gateway."""


@gateway.command("start")
@click.option(
    "--install",
    is_flag=True,
    help="Generate and enable systemd/launchd service",
)
def gateway_start(install: bool) -> None:
    """Start the gateway daemon."""
    if install:
        import platform as plat

        from openjarvis.daemon.service import (
            generate_launchd_plist,
            generate_systemd_service,
        )

        if plat.system() == "Darwin":
            plist_path = (
                Path.home() / "Library/LaunchAgents/com.openjarvis.gateway.plist"
            )
            generate_launchd_plist(plist_path)
            click.echo(f"Wrote {plist_path}")
            subprocess.run(
                ["launchctl", "load", str(plist_path)],
                check=False,
            )
        else:
            service_path = (
                Path.home() / ".config/systemd/user/openjarvis-gateway.service"
            )
            generate_systemd_service(service_path)
            click.echo(f"Wrote {service_path}")
            subprocess.run(
                ["systemctl", "--user", "daemon-reload"],
                check=False,
            )
            subprocess.run(
                ["systemctl", "--user", "enable", "--now", "openjarvis-gateway"],
                check=False,
            )
    else:
        click.echo("Starting OpenJarvis gateway (foreground)...")
        click.echo("Gateway started. Press Ctrl+C to stop.")


@gateway.command("stop")
def gateway_stop() -> None:
    """Stop the gateway daemon."""
    import platform as plat

    if plat.system() == "Darwin":
        subprocess.run(
            ["launchctl", "remove", "com.openjarvis.gateway"],
            check=False,
        )
    else:
        subprocess.run(
            ["systemctl", "--user", "stop", "openjarvis-gateway"],
            check=False,
        )
    click.echo("Gateway stopped.")


@gateway.command("status")
def gateway_status() -> None:
    """Check gateway status."""
    import platform as plat

    if plat.system() == "Darwin":
        subprocess.run(
            ["launchctl", "list", "com.openjarvis.gateway"],
            check=False,
        )
    else:
        subprocess.run(
            ["systemctl", "--user", "status", "openjarvis-gateway"],
            check=False,
        )


@gateway.command("logs")
def gateway_logs() -> None:
    """View gateway logs."""
    import platform as plat

    if plat.system() == "Darwin":
        click.echo("Check ~/Library/Logs/com.openjarvis.gateway.log")
    else:
        subprocess.run(
            ["journalctl", "--user", "-u", "openjarvis-gateway", "-f"],
            check=False,
        )


# ── jarvis tool ───────────────────────────────────────────────────────────────


@click.group()
def tool() -> None:
    """Manage tools — list, inspect."""


@tool.command("list")
def list_tools() -> None:
    """List all registered tools with their descriptions."""
    console = Console(stderr=True)
    try:
        import openjarvis.tools  # noqa: F401
        from openjarvis.core.registry import ToolRegistry

        keys = sorted(ToolRegistry.keys())
        if not keys:
            console.print("[dim]No tools registered.[/dim]")
            return

        table = Table(title="Registered Tools")
        table.add_column("Name", style="cyan")
        table.add_column("Description", style="green", max_width=60)
        table.add_column("Category", style="yellow")

        for key in keys:
            tool_cls = ToolRegistry.get(key)
            description = ""
            category = ""
            try:
                tool_instance = tool_cls() if callable(tool_cls) else tool_cls
                if hasattr(tool_instance, "spec"):
                    spec = tool_instance.spec
                    description = getattr(spec, "description", "")[:60]
                    category = getattr(spec, "category", "")
            except Exception:
                description = "N/A (instantiation error)"

            table.add_row(key, description, category)

        console.print(table)
        console.print(f"\n[dim]Total: {len(keys)} tool(s)[/dim]")
    except Exception as exc:
        console.print(f"[red]Error: {exc}[/red]")


@tool.command("inspect")
@click.argument("tool_name")
def tool_inspect(tool_name: str) -> None:
    """Show detailed information about a specific tool."""
    console = Console(stderr=True)
    try:
        import openjarvis.tools  # noqa: F401
        from openjarvis.core.registry import ToolRegistry

        if not ToolRegistry.contains(tool_name):
            console.print(f"[red]Tool not found: {tool_name}[/red]")
            console.print("[dim]Run 'jarvis tool list' to see available tools.[/dim]")
            return

        tool_cls = ToolRegistry.get(tool_name)
        console.print(f"[bold]{tool_name}[/bold]")

        try:
            tool_instance = tool_cls() if callable(tool_cls) else tool_cls
            if hasattr(tool_instance, "spec"):
                spec = tool_instance.spec
                console.print(f"  [cyan]Name:[/cyan] {getattr(spec, 'name', 'N/A')}")
                console.print(
                    f"  [cyan]Description:[/cyan] {getattr(spec, 'description', 'N/A')}"
                )
                category = getattr(spec, "category", "N/A") or "none"
                console.print(f"  [cyan]Category:[/cyan] {category}")

                params = getattr(spec, "parameters", {})
                if params:
                    console.print("  [cyan]Parameters:[/cyan]")
                    if isinstance(params, dict) and "properties" in params:
                        for param_name, param_info in params["properties"].items():
                            param_type = param_info.get("type", "any")
                            param_desc = param_info.get("description", "")
                            console.print(
                                f"    • {param_name}: {param_type} — {param_desc}"
                            )
                    else:
                        console.print(f"    {params}")
        except Exception as exc:
            console.print(f"[yellow]Note: Could not instantiate tool: {exc}[/yellow]")

    except Exception as exc:
        console.print(f"[red]Error: {exc}[/red]")


__all__ = ["auth", "gateway", "tool", "tunnel", "workflow"]
