"""Consolidated CLI utility commands: vault, registry, add (MCP), and pearl."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import click
from rich.console import Console
from rich.table import Table

from openjarvis.core.config import DEFAULT_CONFIG_DIR

# ── jarvis vault ──────────────────────────────────────────────────────────────

_VAULT_FILE = DEFAULT_CONFIG_DIR / "vault.enc"
_VAULT_KEY_FILE = DEFAULT_CONFIG_DIR / ".vault_key"


def _get_or_create_key() -> bytes:
    """Get or create a Fernet encryption key."""
    try:
        from cryptography.fernet import Fernet
    except ImportError:
        raise ImportError(
            "cryptography not installed. Install with: uv sync --extra security-signing"
        )

    if _VAULT_KEY_FILE.exists():
        return _VAULT_KEY_FILE.read_bytes().strip()

    key = Fernet.generate_key()
    DEFAULT_CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    _VAULT_KEY_FILE.write_bytes(key)
    _VAULT_KEY_FILE.chmod(0o600)
    return key


def _load_vault() -> dict:
    """Load and decrypt vault contents."""
    if not _VAULT_FILE.exists():
        return {}
    try:
        from cryptography.fernet import Fernet

        key = _get_or_create_key()
        f = Fernet(key)
        encrypted = _VAULT_FILE.read_bytes()
        decrypted = f.decrypt(encrypted)
        return json.loads(decrypted.decode())
    except Exception:
        return {}


def _save_vault(data: dict) -> None:
    """Encrypt and save vault contents."""
    from cryptography.fernet import Fernet

    key = _get_or_create_key()
    f = Fernet(key)
    plaintext = json.dumps(data).encode()
    encrypted = f.encrypt(plaintext)
    DEFAULT_CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    _VAULT_FILE.write_bytes(encrypted)
    _VAULT_FILE.chmod(0o600)


@click.group()
def vault() -> None:
    """Manage encrypted credentials."""


@vault.command("set")
@click.argument("key")
@click.argument("value")
def vault_set(key: str, value: str) -> None:
    """Store a credential in the vault."""
    console = Console(stderr=True)
    try:
        data = _load_vault()
        data[key] = value
        _save_vault(data)
        console.print(f"[green]Stored credential: {key}[/green]")
    except ImportError as exc:
        console.print(f"[red]{exc}[/red]")
        sys.exit(1)


@vault.command("get")
@click.argument("key")
def vault_get(key: str) -> None:
    """Retrieve a credential from the vault."""
    console = Console(stderr=True)
    try:
        data = _load_vault()
        if key in data:
            console.print(data[key])
        else:
            console.print(f"[yellow]Key not found: {key}[/yellow]")
    except ImportError as exc:
        console.print(f"[red]{exc}[/red]")
        sys.exit(1)


@vault.command("list")
def vault_list() -> None:
    """List all stored credential keys."""
    console = Console(stderr=True)
    try:
        data = _load_vault()
        if not data:
            console.print("[dim]Vault is empty.[/dim]")
            return
        table = Table(title="Vault Keys")
        table.add_column("Key", style="cyan")
        table.add_column("Value Preview", style="dim")
        for k, v in sorted(data.items()):
            preview = v[:4] + "****" if len(v) > 4 else "****"
            table.add_row(k, preview)
        console.print(table)
    except ImportError as exc:
        console.print(f"[red]{exc}[/red]")


@vault.command("remove")
@click.argument("key")
def vault_remove(key: str) -> None:
    """Remove a credential from the vault."""
    console = Console(stderr=True)
    try:
        data = _load_vault()
        if key in data:
            del data[key]
            _save_vault(data)
            console.print(f"[green]Removed: {key}[/green]")
        else:
            console.print(f"[yellow]Key not found: {key}[/yellow]")
    except ImportError as exc:
        console.print(f"[red]{exc}[/red]")


# ── jarvis registry ───────────────────────────────────────────────────────────


def _load_registry_map() -> tuple[dict[str, object], dict[str, object]]:
    """Import all registries and return (by_name, aliases) lookup dicts."""
    from openjarvis.core.registry import (
        AgentRegistry,
        BenchmarkRegistry,
        ChannelRegistry,
        CompressionRegistry,
        EngineRegistry,
        LearningRegistry,
        MemoryRegistry,
        ModelRegistry,
        RouterPolicyRegistry,
        SkillRegistry,
        SpeechRegistry,
        ToolRegistry,
    )

    by_name = {
        "ToolRegistry": ToolRegistry,
        "AgentRegistry": AgentRegistry,
        "EngineRegistry": EngineRegistry,
        "MemoryRegistry": MemoryRegistry,
        "ModelRegistry": ModelRegistry,
        "ChannelRegistry": ChannelRegistry,
        "LearningRegistry": LearningRegistry,
        "SkillRegistry": SkillRegistry,
        "BenchmarkRegistry": BenchmarkRegistry,
        "RouterPolicyRegistry": RouterPolicyRegistry,
        "SpeechRegistry": SpeechRegistry,
        "CompressionRegistry": CompressionRegistry,
    }

    aliases: dict[str, object] = {}
    _alias_map = {
        "ToolRegistry": ("tool", "tools"),
        "AgentRegistry": ("agent", "agents"),
        "EngineRegistry": ("engine", "engines"),
        "MemoryRegistry": ("memory", "memories"),
        "ModelRegistry": ("model", "models"),
        "ChannelRegistry": ("channel", "channels"),
        "LearningRegistry": ("learning", "learnings"),
        "SkillRegistry": ("skill", "skills"),
        "BenchmarkRegistry": ("benchmark", "benchmarks"),
        "RouterPolicyRegistry": ("router", "routers"),
        "SpeechRegistry": ("speech", "speeches"),
        "CompressionRegistry": ("compression", "compressions"),
    }
    for class_name, cls in by_name.items():
        aliases[class_name] = cls
        for alias in _alias_map[class_name]:
            aliases[alias] = cls

    return by_name, aliases


@click.group()
def registry() -> None:
    """Inspect registered components — list registries, show entries."""


@registry.command("list")
def list_registries() -> None:
    """List all available registries."""
    console = Console(stderr=True)

    table = Table(title="Available Registries")
    table.add_column("Registry", style="cyan")
    table.add_column("Module", style="green")
    table.add_column("Entry Count", style="yellow")

    try:
        by_name, _ = _load_registry_map()
    except Exception as exc:
        console.print(f"[red]Error loading registries: {exc}[/red]")
        return

    module_path = "openjarvis.core.registry"
    for reg_name, registry_cls in by_name.items():
        try:
            count = len(registry_cls.keys())
            table.add_row(reg_name, module_path, str(count))
        except Exception as exc:
            table.add_row(reg_name, module_path, f"[red]Error: {exc}[/red]")

    console.print(table)


@registry.command("show")
@click.argument("registry_name")
@click.option(
    "--verbose", "-v", is_flag=True, default=False, help="Show full entry details"
)
def registry_show(registry_name: str, verbose: bool) -> None:
    """Show entries in a specific registry."""
    console = Console(stderr=True)

    try:
        _, aliases = _load_registry_map()

        registry_cls = aliases.get(registry_name)
        if registry_cls is None:
            console.print(f"[red]Unknown registry: {registry_name}[/red]")
            console.print(
                "[dim]Run 'jarvis registry list' to see available registries.[/dim]"
            )
            return

        keys = registry_cls.keys()
        if not keys:
            console.print(f"[dim]{registry_name} is empty.[/dim]")
            return

        console.print(f"[bold]{registry_name}[/bold] — {len(keys)} entry/entries")

        if verbose:
            for key in keys:
                entry = registry_cls.get(key)
                console.print(f"\n  [cyan]{key}[/cyan]")
                console.print(f"    Type: {type(entry).__name__}")
                console.print(f"    Value: {entry}")
        else:
            table = Table()
            table.add_column("Key", style="cyan")
            table.add_column("Type", style="green")
            table.add_column("Value", style="white", max_width=80)
            for key in keys:
                entry = registry_cls.get(key)
                table.add_row(key, type(entry).__name__, str(entry))
            console.print(table)

    except Exception as exc:
        console.print(f"[red]Error: {exc}[/red]")


# ── jarvis add (MCP quick setup) ──────────────────────────────────────────────

_MCP_CONFIG_DIR = DEFAULT_CONFIG_DIR / "mcp"

_MCP_TEMPLATES = {
    "github": {
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-github"],
        "env_key": "GITHUB_PERSONAL_ACCESS_TOKEN",
        "description": "GitHub API (repos, issues, PRs)",
    },
    "filesystem": {
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-filesystem"],
        "env_key": None,
        "description": "Local filesystem operations",
    },
    "slack": {
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-slack"],
        "env_key": "SLACK_BOT_TOKEN",
        "description": "Slack workspace integration",
    },
    "postgres": {
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-postgres"],
        "env_key": "POSTGRES_CONNECTION_STRING",
        "description": "PostgreSQL database",
    },
    "brave-search": {
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-brave-search"],
        "env_key": "BRAVE_API_KEY",
        "description": "Brave web search",
    },
    "memory": {
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-memory"],
        "env_key": None,
        "description": "Knowledge graph memory",
    },
    "puppeteer": {
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-puppeteer"],
        "env_key": None,
        "description": "Browser automation via Puppeteer",
    },
    "google-maps": {
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-google-maps"],
        "env_key": "GOOGLE_MAPS_API_KEY",
        "description": "Google Maps API",
    },
}


@click.command()
@click.argument("server_name")
@click.option("--key", default=None, help="API key or token for the server.")
@click.option(
    "--args",
    "extra_args",
    default=None,
    help="Additional arguments (comma-separated).",
)
def add(server_name: str, key: str | None, extra_args: str | None) -> None:
    """Add an MCP server configuration."""
    console = Console(stderr=True)

    template = _MCP_TEMPLATES.get(server_name)
    if template is None:
        console.print(f"[red]Unknown MCP server: {server_name}[/red]")
        console.print("[dim]Known servers:[/dim]")
        for name, tmpl in _MCP_TEMPLATES.items():
            console.print(f"  [cyan]{name}[/cyan] — {tmpl['description']}")
        sys.exit(1)

    config: dict[str, object] = {
        "command": template["command"],
        "args": list(template["args"]),
    }

    if extra_args:
        config["args"].extend(a.strip() for a in extra_args.split(","))  # type: ignore[union-attr]

    env: dict[str, str] = {}
    env_key = template["env_key"]
    if env_key:
        if key:
            env[str(env_key)] = key
        else:
            console.print(
                f"[yellow]Tip: Pass --key to set {env_key},"
                " or set it as an environment variable.[/yellow]"
            )
    if env:
        config["env"] = env

    _MCP_CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    config_file = _MCP_CONFIG_DIR / f"{server_name}.json"
    config_file.write_text(json.dumps(config, indent=2))

    console.print(
        f"[green]Added MCP server: {server_name}[/green]\n"
        f"  Config: {config_file}\n"
        f"  Description: {template['description']}"
    )
    if env_key and not key:
        console.print(f"  [dim]Set {env_key} env var or re-run with --key[/dim]")


# ── jarvis pearl ──────────────────────────────────────────────────────────────

PASSTHROUGH = {"ignore_unknown_options": True, "allow_extra_args": True}


def _candidate_roots(pearl_home: str | None) -> list[Path]:
    roots: list[Path] = []
    if pearl_home:
        roots.append(Path(pearl_home).expanduser())
    env_home = os.environ.get("PEARL_HOME")
    if env_home:
        roots.append(Path(env_home).expanduser())
    roots.extend(
        [
            Path.cwd() / "pearl",
            Path.cwd().parent / "pearl",
            Path.home() / "pearl",
        ]
    )
    return roots


def _resolve_binary(name: str, pearl_home: str | None = None) -> str | None:
    found = shutil.which(name)
    if found:
        return found
    for root in _candidate_roots(pearl_home):
        candidate = root / "bin" / name
        if candidate.exists() and os.access(candidate, os.X_OK):
            return str(candidate)
    return None


def _require_binary(name: str, pearl_home: str | None = None) -> str:
    binary = _resolve_binary(name, pearl_home)
    if binary is None:
        raise click.ClickException(
            f"Pearl binary {name!r} not found. Set PEARL_HOME=/path/to/pearl "
            "or put Pearl's bin/ directory on PATH."
        )
    return binary


def _run(name: str, args: tuple[str, ...], pearl_home: str | None = None) -> int:
    binary = _require_binary(name, pearl_home)
    completed = subprocess.run([binary, *args], check=False)
    return completed.returncode


def _run_capture(
    name: str, args: tuple[str, ...], pearl_home: str | None = None
) -> subprocess.CompletedProcess[str]:
    binary = _require_binary(name, pearl_home)
    return subprocess.run(
        [binary, *args],
        check=False,
        capture_output=True,
        text=True,
    )


@click.group()
def pearl() -> None:
    """Access Pearl node, wallet, and RPC tools."""


@pearl.command("doctor")
@click.option("--pearl-home", type=click.Path(file_okay=False), default=None)
def pearl_doctor(pearl_home: str | None) -> None:
    """Show whether Pearl native binaries are discoverable."""
    click.echo("Pearl CLI Doctor")
    for name in ("pearld", "oyster", "prlctl"):
        binary = _resolve_binary(name, pearl_home)
        if binary:
            click.echo(f"  {name:<8} {binary} OK")
        else:
            click.echo(f"  {name:<8} not found FAIL")
    click.echo("Set PEARL_HOME=/path/to/pearl if binaries are not on PATH.")


@pearl.command("node", context_settings=PASSTHROUGH)
@click.option("--pearl-home", type=click.Path(file_okay=False), default=None)
@click.argument("args", nargs=-1, type=click.UNPROCESSED)
@click.pass_context
def node(ctx: click.Context, pearl_home: str | None, args: tuple[str, ...]) -> None:
    """Run ``pearld`` with pass-through arguments."""
    ctx.exit(_run("pearld", args, pearl_home))


@pearl.command("wallet", context_settings=PASSTHROUGH)
@click.option("--pearl-home", type=click.Path(file_okay=False), default=None)
@click.argument("args", nargs=-1, type=click.UNPROCESSED)
@click.pass_context
def wallet(ctx: click.Context, pearl_home: str | None, args: tuple[str, ...]) -> None:
    """Run ``oyster`` with pass-through arguments."""
    ctx.exit(_run("oyster", args, pearl_home))


@pearl.command("ctl", context_settings=PASSTHROUGH)
@click.option("--pearl-home", type=click.Path(file_okay=False), default=None)
@click.argument("args", nargs=-1, type=click.UNPROCESSED)
@click.pass_context
def ctl(ctx: click.Context, pearl_home: str | None, args: tuple[str, ...]) -> None:
    """Run ``prlctl`` with pass-through arguments."""
    ctx.exit(_run("prlctl", args, pearl_home))


@pearl.command("address")
@click.option("--pearl-home", type=click.Path(file_okay=False), default=None)
@click.option("-u", "--user", default="rpcuser", show_default=True)
@click.option("-P", "--password", default="rpcpass", show_default=True)
@click.option("-s", "--server", default="localhost:44207", show_default=True)
@click.option("--notls/--tls", default=True, show_default=True)
@click.option("--skipverify/--verify", default=True, show_default=True)
def address(
    pearl_home: str | None,
    user: str,
    password: str,
    server: str,
    notls: bool,
    skipverify: bool,
) -> None:
    """Generate a Pearl wallet address through Oyster's wallet RPC."""
    args = ["--wallet", "-u", user, "-P", password, "-s", server]
    if notls:
        args.append("--notls")
    elif skipverify:
        args.append("--skipverify")
    args.append("getnewaddress")

    completed = _run_capture("prlctl", tuple(args), pearl_home)
    if completed.stdout:
        click.echo(completed.stdout.rstrip())
    if completed.stderr:
        click.echo(completed.stderr.rstrip(), err=True)
    if completed.returncode:
        raise click.ClickException(f"prlctl exited with {completed.returncode}")


__all__ = ["add", "pearl", "registry", "vault"]
