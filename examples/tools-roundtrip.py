"""A source/installed Core client invoking the standalone sibling application's CLI.
No shell=True, no managed session, no third-party service. Supply a trusted local
CLI path as argv[1], or install pentad-tools and use the default.
"""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
if (Path(__file__).resolve().parents[1] / 'python').is_dir():
    sys.path.insert(0,str(Path(__file__).resolve().parents[1] / 'python'))
from pentad_core import WIRE_VERSION, file_job, line
cli = sys.argv[1] if len(sys.argv)>1 else 'pentad-tools'
with TemporaryDirectory(prefix="pentad-core-interop-") as scratch:
    sample = Path(scratch) / "sample.txt"
    sample.write_bytes(b"Pentad")
    job = file_job("checksum",[sample.as_uri()],{"algorithm":"sha256"})
    command = [cli,"run","--protocol",str(WIRE_VERSION)]
    p = subprocess.run(command,input=line(job),capture_output=True,timeout=10,check=True)
    result = json.loads(p.stdout)
    expected = hashlib.sha256(b"Pentad").hexdigest()+"  sample.txt"
    if result.get("ok") is not True or result.get("text") != expected:
        raise RuntimeError("Unexpected Tools result")
print("standalone Tools CLI -> file checksum: verified")
