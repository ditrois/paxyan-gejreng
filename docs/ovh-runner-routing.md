# OVH Actions routing

Trusted private same-repository pull requests and repository branch pushes use
`ditrois-ci-ovh`. Default-branch dispatches and schedules retain their original
triggers and business guards and also use OVH. Production receiver jobs use the
separate, protected `ditrois-deploy-ovh` registration on the same CI VPS; their
original deployment flags, branch checks and environment restrictions remain.
Untrusted forks/authors and public repositories cannot use these registrations.

Each job gets a disposable non-root container. Do not mount the Docker socket or
host directories, add production keys to PR CI, or remove required tests to make
routing pass. Use preinstalled runtimes and Playwright OS libraries rather than
requesting sudo in a job. CI has no direct production origin access; the separate
deployment network permits only the restricted origin SSH receiver and public
verification requests. PostgreSQL/Redis/Mailpit, where needed, run inside the job
container with fresh data and loopback listeners, not against production data.

Run `node --test .github/scripts/ovh-default-routing.test.mjs` after workflow changes.
The policy JSON names the expected jobs. Tests evaluate the actual workflow runner
expressions across main/default pushes, PR trust boundaries, other refs and
manual/scheduled events. A local routing pass is not proof of application tests,
production activation, successful business automation or physical device checks;
record the actual GitHub job and deployment result separately. Do not dispatch
state-changing manual workflows merely to test their runner routing.

Browser export checks must wait for the single real encoder to finalize before asserting its completion toast. Keep the whole-test deadline, one-worker assertion and nonempty destination-file check; do not equate encoder duration with a five-second toast-rendering deadline.
