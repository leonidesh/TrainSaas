## 1

Dropping display_name directly is risky with rolling deployment. Old instances are still running, and once they query display_name they'll get Column not found. Rolling back doesn't really save you either — the old code still can't find that column, and the original data is gone. And anything written to full_name in between the deploy and the rollback, the old code can't read it.

So usually you add full_name first, keep it in sync, and have the new code write both columns. Wait until the new code is fully out and running clean, then drop the old one. One thing that's easy to miss: reads still go to the old column during the transition, and the historical rows need backfilling. Otherwise the new code just reads a bunch of nulls.

## 2

Shortening the TTL to 5 seconds doesn't really fix it. A still has a 5-second window to write that stale 'Active' into the cache. TTL only shortens how long the dirty value lives, it doesn't stop it from being written.

The usual fix is a version number. B updates the record, bumps the version, deletes or refreshes the cache. When A goes to write, it compares versions, sees it's stale, and skips the write. If C comes along and reactivates it, the version moves again, and A's write still gets rejected.

## 3

B takes 2 seconds, the caller times out at 100ms with up to 3 retries, so worst case about 0.4 seconds per request. At 1000 QPS that's around 400 concurrent threads. Service A has 50. They're gone almost instantly. And with no isolation, other endpoints can't get a thread at all, so the whole service goes down — cascading failure.

A better design would give /report its own thread pool, bulkhead isolation, so core business is protected. Plus a circuit breaker that trips when the failure rate climbs, and a bounded queue that just rejects when it's full. When B is unhealthy, /report should fail fast — an error with Retry-After, or fallback data marked as degraded. Though the exact numbers, timeouts and thresholds, are better set after load testing.
