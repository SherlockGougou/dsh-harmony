# Security Policy

## Reporting a vulnerability

Please report security issues through GitHub's private vulnerability reporting:

<https://github.com/SherlockGougou/dsh-harmony/security/advisories/new>

Do not open a public issue for an unpatched vulnerability. Include the affected
version, a minimal reproduction, and the impact you observed. We will
acknowledge the report and coordinate disclosure through the advisory.

## Scope

DSH Harmony runs local HDC, hvigor, ohpm, DevEco Studio and optional
devecocli commands. Treat project directories, device output, logs and
documentation content as untrusted input.

The plugin restricts screenshot reads and documentation assets to their
configured directories, but it is not a sandbox. Installing a plugin grants
the same local-user access as DSH itself. Review the source before installing
plugins from third parties.

Never include credentials, device serial numbers, signing material or private
project content in a public issue.
