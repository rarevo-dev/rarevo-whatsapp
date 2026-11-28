# Offline end-to-end tests

Run the real backend code against a real PostgreSQL without Redis, npm packages or Meta.
`stand-ins/` replaces `pg` (via psql), `bullmq`, `ioredis` and `express` for the test only.

    createdb e2e   # empty database; PGPORT/PGDB select it (psql on /tmp socket)
    PGDB=e2e DATABASE_URL=postgres://x NODE_PATH=$PWD/stand-ins SEND_QUEUE_ATTEMPTS=2 node e2e.js ../../backend
    createdb tm && PGDB=tm DATABASE_URL=postgres://x NODE_PATH=$PWD/stand-ins node team-e2e.js ../../backend
    createdb st
    PGDB=st DATABASE_URL=postgres://x NODE_PATH=$PWD/stand-ins node storage-e2e.js ../../backend
