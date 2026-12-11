"""Consolidated CLI UI, preset, screen, install-detect, and consent helpers."""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any, Optional

from openjarvis.core import config as _cfg
from openjarvis.core.config import AnalyticsConfig

if TYPE_CHECKING:
    import click

    from openjarvis.cli._bg_state import BgStatus

# ── Startup banner ────────────────────────────────────────────────────────────

_WORDMARK = (
    "  ___                       _                  _     ",
    " / _ \\ _ __   ___ _ __     | | __ _ _ ____   _(_)___ ",
    "| | | | '_ \\ / _ \\ '_ \\ _  | |/ _` | '__\\ \\ / / / __|",
    "| |_| | |_) |  __/ | | | |_| | (_| | |   \\ V /| \\__ \\",
    " \\___/| .__/ \\___|_| |_|\\___/ \\__,_|_|    \\_/ |_|___/",
    "      |_|                                            ",
)

_TAGLINE = "Personal AI, On Personal Devices"


def print_banner(quiet: bool = False) -> None:
    """Print the OpenJarvis startup banner. No-op when quiet."""
    if quiet:
        return
    try:
        from rich.console import Console

        console = Console()
        for line in _WORDMARK:
            console.print(line, style="bold bright_blue", highlight=False, markup=False)
        console.print(f"      {_TAGLINE}", style="cyan", highlight=False, markup=False)
        console.print()
    except ImportError:
        for line in _WORDMARK:
            print(line)
        print(f"      {_TAGLINE}")
        print()


# ── Chat startup banner & background notifications ────────────────────────────


def render_startup_banner(status: BgStatus) -> str:
    """Return a single-line banner string, or empty if all background work is done."""
    if status.all_ready():
        return ""

    parts: list[str] = []

    if status.rust_extension == "pending":
        parts.append("Rust extension building")
    elif status.rust_extension == "failed":
        parts.append("⚠ Rust extension failed (run `jarvis doctor`)")

    for model_id, state in status.models.items():
        if state == "downloading":
            parts.append(f"{model_id} downloading")
        elif state == "failed":
            parts.append(f"⚠ {model_id} failed (run `jarvis doctor`)")

    if not parts:
        return ""
    return "Background: " + " · ".join(parts) + ". Type to start."


class NotificationDispatcher:
    """Compute one-shot notifications when background tasks transition state."""

    def __init__(self, initial: BgStatus) -> None:
        self._reported_rust: bool = initial.rust_extension in ("ready", "failed")
        self._reported_models: set[str] = {
            m for m, s in initial.models.items() if s in ("ready", "failed")
        }

    def diff(self, latest: BgStatus) -> list[str]:
        msgs: list[str] = []

        if not self._reported_rust:
            if latest.rust_extension == "ready":
                msgs.append("✓ Rust extension ready — memory features unlocked")
                self._reported_rust = True
            elif latest.rust_extension == "failed":
                msgs.append(
                    "⚠ Rust extension failed to build (memory features unavailable). "
                    "Run `jarvis doctor` for details."
                )
                self._reported_rust = True

        for model_id, state in latest.models.items():
            if model_id in self._reported_models:
                continue
            if state == "ready":
                msgs.append(f"✓ {model_id} ready — try `/model {model_id}`")
                self._reported_models.add(model_id)
            elif state == "failed":
                msgs.append(
                    f"⚠ {model_id} download failed. Run `jarvis doctor` for details."
                )
                self._reported_models.add(model_id)

        return msgs


# ── Tool name resolution ──────────────────────────────────────────────────────


def _normalize_tool_names(value: Any) -> list[str]:
    """Normalize configured tool names from string or list-like values."""
    if value is None:
        return []
    if isinstance(value, str):
        return [part.strip() for part in value.split(",") if part.strip()]
    if isinstance(value, (list, tuple, set)):
        names = []
        for item in value:
            text = str(item).strip()
            if text:
                names.append(text)
        return names

    text = str(value).strip()
    return [text] if text else []


def resolve_tool_names(
    cli_value: str | None,
    *configured_values: Any,
) -> list[str]:
    """Resolve tool names, preferring explicit CLI values over config fallbacks."""
    cli_names = _normalize_tool_names(cli_value)
    if cli_names:
        return cli_names

    for configured in configured_values:
        names = _normalize_tool_names(configured)
        if names:
            return names

    return []


# ── Starter config presets ────────────────────────────────────────────────────

_PACKAGE_DIR = Path(__file__).resolve().parents[1]
PACKAGED_PRESETS_DIR = _PACKAGE_DIR / "presets"
SOURCE_PRESETS_DIR = _PACKAGE_DIR.parents[1] / "configs" / "openjarvis" / "examples"


def preset_search_paths() -> list[Path]:
    """Directories searched for ``<name>.toml``, in priority order."""
    return [PACKAGED_PRESETS_DIR, SOURCE_PRESETS_DIR]


def resolve_preset(name: str) -> Path | None:
    """Return the path of preset ``name``, or ``None`` if no copy exists."""
    for directory in preset_search_paths():
        candidate = directory / f"{name}.toml"
        if candidate.is_file():
            return candidate
    return None


def available_presets() -> list[str]:
    """Sorted names of every preset found across the search paths."""
    names: set[str] = set()
    for directory in preset_search_paths():
        if directory.is_dir():
            names.update(path.stem for path in directory.glob("*.toml"))
    return sorted(names)


# ── Bare-`jarvis` first-run routing ───────────────────────────────────────────


def check_and_route(ctx: click.Context) -> None:
    """Route bare ``jarvis`` to chat when configured, or init on first run."""
    if ctx.invoked_subcommand is not None:
        return

    from openjarvis.cli.chat_cmd import chat as chat_cmd
    from openjarvis.cli.init_cmd import init as init_cmd

    if _cfg.DEFAULT_CONFIG_PATH.exists():
        pick_bare = bool(getattr(ctx, "obj", None) and ctx.obj.get("pick_model_bare"))
        skip = (os.environ.get("JARVIS_SKIP_MODEL_PICK", "") or "").strip().lower() in (
            "1",
            "true",
            "yes",
        )
        use_pick = pick_bare or (sys.stdin.isatty() and not skip)
        ctx.invoke(chat_cmd, pick_model=use_pick)
    else:
        ctx.invoke(init_cmd, from_bare_jarvis=True)


# ── Rich-formatted error hints ────────────────────────────────────────────────


def hint_no_config() -> str:
    """Return a suggestion when no config file is found."""
    return (
        "[yellow]Hint:[/yellow] No config file found.\n"
        "  Run [bold]jarvis init[/bold] to detect hardware and generate "
        "[cyan]~/.openjarvis/config.toml[/cyan].\n"
        "  Or run [bold]jarvis quickstart[/bold] for a guided setup."
    )


def hint_no_engine(engine_name: Optional[str] = None) -> str:
    """Return a suggestion when the inference engine is unreachable."""
    name = engine_name or "ollama"
    return (
        f"[yellow]Hint:[/yellow] Engine '{name}' is not reachable.\n"
        f"  Make sure the {name} server is running.\n"
        "  Run [bold]jarvis doctor[/bold] to check all engines.\n"
        "  Run [bold]jarvis quickstart[/bold] for guided setup.\n"
        "\n"
        "  [dim]To use a remote engine:[/dim]\n"
        f"    [cyan]jarvis config set engine.{name}.host http://<remote-ip>:<port>[/cyan]\n"
        f"    [dim]or[/dim] [cyan]export OLLAMA_HOST=http://<remote-ip>:11434[/cyan]"
    )


def hint_no_model(model_name: Optional[str] = None) -> str:
    """Return a suggestion when no model is available."""
    if model_name:
        return (
            f"[yellow]Hint:[/yellow] Model '{model_name}' not found.\n"
            f"  Try: [bold]ollama pull {model_name}[/bold]\n"
            "  Run [bold]jarvis model list[/bold] to see available models."
        )
    return (
        "[yellow]Hint:[/yellow] No models available.\n"
        "  Pull a model first: [bold]ollama pull qwen3.5:2b[/bold]\n"
        "  Run [bold]jarvis model list[/bold] to see available models."
    )


def mining_not_running_hint(cfg: object | None, sidecar_present: bool) -> Optional[str]:
    """Return a mining hint when configured but no session sidecar exists."""
    if cfg is None or sidecar_present:
        return None
    return "mining configured but not running - start it with `jarvis mine start`"


# ── Optional analytics terminal consent ───────────────────────────────────────


def ask_analytics_consent(host: str | None = None) -> bool:
    """Ask once per init; a deliberate Enter/Y consents, EOF/cancellation does not."""
    import click

    stream = click.get_text_stream("stdin")
    if not stream.isatty():
        return False
    click.echo(
        "\nHelp improve OpenJarvis by sharing optional usage statistics.\n"
        "Data includes feature usage, timings, token counts, error categories,\n"
        "environment metadata, and a random installation ID.\n"
        "Recipient: the OpenJarvis team's PostHog analytics endpoint.\n"
        "Privacy details: https://open-jarvis.github.io/OpenJarvis/telemetry/\n"
        "You can disable sharing later: jarvis config set analytics.enabled false\n"
        "(then restart the server and reload the app).\n"
        "Declining does not change OpenJarvis functionality.",
        err=True,
    )
    click.echo(f"Analytics destination: {host or AnalyticsConfig().host}", err=True)
    while True:
        click.echo("Press Enter or Y to consent, or N to decline: ", nl=False, err=True)
        try:
            answer = stream.readline()
        except (EOFError, KeyboardInterrupt):
            click.echo(err=True)
            return False
        if not answer:
            return False
        answer = answer.strip().lower()
        if answer in ("", "y", "yes"):
            return True
        if answer in ("n", "no"):
            return False
        click.echo("Please press Enter, type Y, or type N.", err=True)


def apply_analytics_choice(content: str, choice: bool | None, *, prompt: bool) -> str:
    """Persist an explicit flag or terminal choice in generated/copied TOML."""
    import click
    import tomlkit

    if choice is None:
        if not prompt or not click.get_text_stream("stdin").isatty():
            return content
        doc = tomlkit.parse(content)
        host = doc.get("analytics", {}).get("host", AnalyticsConfig().host)
        choice = ask_analytics_consent(str(host))
    doc = tomlkit.parse(content)
    if "analytics" not in doc:
        doc.add("analytics", tomlkit.table())
    doc["analytics"]["enabled"] = choice
    doc["analytics"]["choice_recorded"] = True
    return tomlkit.dumps(doc)


# ── Screen capture for vision input ───────────────────────────────────────────

_PS_CAPTURE = """
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.X, $b.Y, 0, 0, $bmp.Size)
$bmp.Save("{path}", [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
"""


def capture_screen_to_temp() -> str:
    """Capture the screen to a temp PNG and return its absolute path."""
    fd, path = tempfile.mkstemp(prefix="jarvis_screen_", suffix=".png")
    os.close(fd)

    if sys.platform.startswith("win"):
        script = _PS_CAPTURE.replace("{path}", path.replace("\\", "/"))
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True,
            text=True,
            timeout=30,
        )
        if (
            proc.returncode != 0
            or not os.path.exists(path)
            or not os.path.getsize(path)
        ):
            raise RuntimeError(
                "screen capture failed: "
                + (proc.stderr.strip() or "empty image written")
            )
        return path

    try:
        import mss  # type: ignore

        with mss.mss() as sct:
            sct.shot(mon=-1, output=path)
        return path
    except ImportError:
        pass
    try:
        from PIL import ImageGrab  # type: ignore

        ImageGrab.grab().save(path)
        return path
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(
            "screen capture on this platform needs 'mss' or 'Pillow' "
            "(try: pip install mss)"
        ) from exc


# ── Installation method detection ─────────────────────────────────────────────


@dataclass(frozen=True)
class InstallInfo:
    """How OpenJarvis was installed."""

    kind: str  # "pypi" | "uv-tool" | "editable-git" | "unknown"
    upgrade_command: str
    repo_root: Optional[Path] = None


def detect_install() -> InstallInfo:
    """Return an :class:`InstallInfo` for the running interpreter."""
    try:
        import openjarvis

        pkg_file = Path(openjarvis.__file__).resolve()
    except Exception:
        return InstallInfo(
            kind="unknown",
            upgrade_command="pip install --upgrade openjarvis",
        )

    parts = [p.lower() for p in pkg_file.parts]

    if "uv" in parts and "tools" in parts:
        return InstallInfo(
            kind="uv-tool",
            upgrade_command="uv tool upgrade openjarvis",
        )

    candidate = pkg_file.parent
    for _ in range(8):
        if (candidate / ".git").exists() and (candidate / "pyproject.toml").exists():
            return InstallInfo(
                kind="editable-git",
                upgrade_command="jarvis self-update",
                repo_root=candidate,
            )
        if candidate.parent == candidate:
            break
        candidate = candidate.parent

    if "site-packages" in parts:
        return InstallInfo(
            kind="pypi",
            upgrade_command="pip install --upgrade openjarvis",
        )

    return InstallInfo(
        kind="unknown",
        upgrade_command="pip install --upgrade openjarvis",
    )


__all__ = [
    "InstallInfo",
    "NotificationDispatcher",
    "PACKAGED_PRESETS_DIR",
    "SOURCE_PRESETS_DIR",
    "apply_analytics_choice",
    "ask_analytics_consent",
    "available_presets",
    "capture_screen_to_temp",
    "check_and_route",
    "detect_install",
    "hint_no_config",
    "hint_no_engine",
    "hint_no_model",
    "mining_not_running_hint",
    "preset_search_paths",
    "print_banner",
    "render_startup_banner",
    "resolve_preset",
    "resolve_tool_names",
]
