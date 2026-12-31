"""One controlled clock for the Python oracle and the compiled helper.

Both have short product deadlines (50 ms reads, 200 ms preparation). On a slow
machine either side alone can pass its deadline, which is not a contract
difference. The helper stays unmodified: a test-only library answers its clock
reads. The deadlines themselves are compared by advancing this clock.
"""
from pathlib import Path
import os, subprocess, time
from unittest.mock import patch

# Only stops a hung helper; no assertion depends on real elapsed time. The reader
# fixture freezes the clock this uses, so there the CI job limit applies instead.
HANG_SECONDS = 60


class FixedClock:
    def __init__(self, directory):
        self.wall_ns = time.time_ns()
        self.library = Path(directory) / 'fixed_clock.dylib'
        subprocess.run(['cc', '-dynamiclib', '-arch', 'arm64', '-arch', 'x86_64', '-Wall', '-Werror',
                        '-o', str(self.library), str(Path(__file__).with_name('fixed_clock.c'))], check=True)

    def oracle(self, advance_ms=0):
        """The first monotonic read sets the deadline; later reads are advance_ms later."""
        reads = []

        def monotonic():
            reads.append(None)
            return 1000.0 + (advance_ms / 1000 if len(reads) > 1 else 0)
        return patch('time.monotonic', monotonic)

    def wall(self):
        return patch('time.time_ns', return_value=self.wall_ns)

    def helper_env(self, advance_ms=0):
        return {**os.environ, 'DYLD_INSERT_LIBRARIES': str(self.library),
                'DRIFTY_TEST_CLOCK_ADVANCE_NS': str(advance_ms * 1_000_000),
                'DRIFTY_TEST_CLOCK_WALL_NS': str(self.wall_ns)}
