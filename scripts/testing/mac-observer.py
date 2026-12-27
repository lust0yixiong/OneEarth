"""Audit only the dedicated nested denial. Never start normal candidate modes."""
import ctypes as c
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

check = c.CDLL("/usr/lib/libsandbox.1.dylib", use_errno=True).sandbox_check
check.argtypes = [c.c_int, c.c_char_p, c.c_int]
proc = c.CDLL("/usr/lib/libproc.dylib")
observed = {}
title = "nested Seatbelt fails closed before creating a controller, database or browser"


def record(pid, parent):
    buf = c.create_string_buffer(4096)
    if proc.proc_pidpath(pid, buf, len(buf)) <= 0:
        return False
    image = os.fsdecode(buf.value)
    if (pid, image) not in observed:
        c.set_errno(0)
        if check(pid, b"network-outbound", 0) != 1 or c.get_errno():
            raise RuntimeError("Unverified outbound denial for PID %d" % pid)
        observed[pid, image] = dict(pid=pid, parent=parent, executable=image, outboundDenied=True)
    return True


def observe(pid):
    children = (c.c_int * 64)()
    n = proc.proc_listchildpids(pid, children, c.sizeof(children))
    for child in children[:max(0, n)]:
        if child > 1 and record(child, pid):
            observe(child)


def main():
    if not record(os.getppid(), None) or not record(os.getpid(), os.getppid()):
        raise RuntimeError("Cannot identify controller and observer")
    node, directory = sys.argv[1:]
    if (os.getppid(), str(Path(node).resolve())) not in observed:
        raise RuntimeError("Controller image does not match the requested test runner")
    output = Path(directory)
    request = json.loads((output / "request.json").read_text())
    if (request["stage"] != "nested" or not request["nonce"] or request["selected"] not in (None, "nested")
            or len(request["items"]) != 1 or request["items"][0]["name"] != title):
        raise RuntimeError("Unexpected nested request")
    log = output / "nested.tap"
    argv = [node, "--test", "--test-reporter=tap", "--test-concurrency=1",
            "--test-name-pattern=^" + title + "$", "scripts/testing/candidate-seatbelt.test.mjs"]
    target = None
    denial = None
    with log.open("xb") as stream:
        with subprocess.Popen(argv, env={"PATH": os.environ["PATH"], "NODE_DEBUG": "child_process"},
                              stdin=subprocess.DEVNULL, stdout=stream, stderr=subprocess.STDOUT) as child:
            while child.poll() is None:
                observe(os.getpid())
                if target is None:
                    match = re.search(r"/tmp/oneearth-candidate-[A-Za-z0-9]+/nested", log.read_text())
                    if match:
                        target = Path(match.group()).parent
                if target and denial is None:
                    try:
                        denial = json.loads((target / "nested/report.json").read_text())
                    except (FileNotFoundError, json.JSONDecodeError):
                        pass
                time.sleep(.0006)
    text = log.read_text()
    roots = set(re.findall(r"/tmp/oneearth-candidate-[A-Za-z0-9]+/nested", text))
    removed = target is not None and roots == {str(target / "nested")} and not os.path.lexists(target)
    # Require the runner, the test worker, the real V12 child and its policy installer.
    def descendants(parents, executable):
        return {row["pid"] for row in observed.values() if row["parent"] in parents
                and Path(row["executable"]).name == executable}
    runners = descendants({os.getpid()}, "node")
    workers = descendants(runners, "node")
    candidates = descendants(workers, "node")
    installers = descendants(candidates, "sandbox-exec")
    complete = all(len(group) == 1 for group in [runners, workers, candidates, installers])
    counts = dict(re.findall(r"^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$", text, re.M))
    exact = counts == {"tests":"1", "pass":"1", "fail":"0", "cancelled":"0", "skipped":"0", "todo":"0"}
    expected = {"status":71, "signal":None, "stderr":"sandbox-exec: sandbox_apply: Operation not permitted"}
    stopped = (denial and denial.get("headFailure") == expected and denial.get("testOnly") == "nested-denial"
               and denial.get("passed") is False and denial.get("cleanup") is True
               and "owned" not in denial and "identity" not in denial
               and all(denial.get(field) == [] for field in ("stages", "commands", "cleanupErrors")))
    passed = (child.returncode == 0 and removed and complete and exact and bool(stopped) and
              text.splitlines().count("ok 1 - " + title) == 1)
    report = dict(request, passed=passed, command=argv, exit=child.returncode, cleanup=removed,
                  processes=list(observed.values()), counts=counts, name=title, complete=complete, denial=denial)
    with (output / "nested.json").open("x") as file:
        json.dump(report, file, indent=2)
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
