"""Run the offline 1080p interaction and camera sweep checks in order."""
from pathlib import Path
import runpy
import sys

directory = Path(__file__).resolve().parent
sys.argv = [str(directory/'verify.py'), 'amg']
runpy.run_path(sys.argv[0], run_name='__main__')
runpy.run_path(str(directory/'qa-motion.py'), run_name='__main__')
runpy.run_path(str(directory/'check-amg.py'), run_name='__main__')
