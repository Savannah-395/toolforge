# Security

## Reporting

Use GitHub private vulnerability reporting if the repository has it enabled. Otherwise, open a public issue requesting a private contact channel. Leave sensitive details out of the public issue. Include the ToolForge version and a minimal synthetic reproduction when you have a private channel.

## Operating boundaries

- Keep Studio on a trusted local machine. The Compose file publishes to loopback. Studio has no multi-user authentication. Never expose its relay to the public internet.
- Use sanitized specifications and examples. Project data can persist in browser storage. Ordinary parameters, URL paths and response data can contain sensitive information.
- Inspect any imported operation and its destination. A GET request may have side effects. Generated tools default to previews. A confirmation flag depends on the client obtaining real approval.
- Review generated code and settings before use. Run only trusted bundles. A local owner can edit policies and scripts. Enforce authorization on the API and use scoped credentials.
- Keep tokens in the execution environment. Avoid committing settings containing personal paths or credentials. Regenerate and redistribute bundles after changing permissions.
