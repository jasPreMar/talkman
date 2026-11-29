"""Run the Pablo agent:  uv run agent.py dev"""

from livekit.agents import cli

from pablo.main import server

if __name__ == "__main__":
    cli.run_app(server)
