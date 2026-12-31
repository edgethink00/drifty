// Test only: loaded into the unmodified helper to control the clock it reads.
#include <stdatomic.h>
#include <stdlib.h>
#include <time.h>

static long long setting(const char *name) {
    const char *value = getenv(name);
    if (!value) abort();
    return atoll(value);
}

static int fixed_clock_gettime(clockid_t id, struct timespec *out) {
    static atomic_int reads;
    long long now;
    if (id == CLOCK_UPTIME_RAW) {
        // The first read sets the deadline; every later read is ADVANCE later.
        now = 1000000000000LL;
        if (atomic_fetch_add(&reads, 1) > 0) now += setting("DRIFTY_TEST_CLOCK_ADVANCE_NS");
    } else if (id == CLOCK_REALTIME) {
        now = setting("DRIFTY_TEST_CLOCK_WALL_NS");
    } else {
        return clock_gettime(id, out);
    }
    out->tv_sec = now / 1000000000LL;
    out->tv_nsec = now % 1000000000LL;
    return 0;
}

__attribute__((used, section("__DATA,__interpose"))) static struct {
    const void *replacement;
    const void *original;
} interpose = {(const void *)fixed_clock_gettime, (const void *)clock_gettime};
