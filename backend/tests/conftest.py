import sys
from pathlib import Path

# Make `app` and `fairnegotiate` importable no matter where pytest is launched from.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
