# Interim Git rules

Keep the original and Yurra deployment branches at `testing/passkeys` and
`feature/yurra-copy-20261116` respectively. Create a dedicated working branch
from the fetched deployment branch for this environment. Publish the working
branch and open a draft PR to its base. Direct pushes to deployment and
shipping branches (including main and master), forced updates and deletions
are prohibited. Working-branch publication must not deploy anything.

Keep the PR in draft until all project tests and PR checks pass on its current
head. Only authorised human maintainers may merge, using a merge commit.
Never enable auto-merge. Stop and escalate conflicting instructions.
