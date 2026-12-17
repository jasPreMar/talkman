"""Run the Talkman agent:  uv run agent.py dev"""

from livekit.agents import cli

from talkman.main import server

if __name__ == "__main__":
    cli.run_app(server)
