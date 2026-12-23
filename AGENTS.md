# Bragwave Studio • implementation rules

Read STATUS.md first, then docs/01 through 04. The master prompt defines the product. Follow applicable repository rules and current user instructions. Keep these documents separate from the consumer’s own AGENTS.md.

## Work protocol

- Inspect the repository before scaffolding. Respect its package manager, dirty files and release process. For a new workspace choose pnpm and strict TypeScript. Check supported versions against provider documentation before pinning dependencies. Record the tested matrix and commit one lockfile per independent project.
- Build the earliest unfinished gate with a failing acceptance test. Implement through the real CLI and consumer boundary. Run focused tests, then the full gate. Proceed through remaining gates within scope. Update STATUS.md with commands, outcomes and the next concrete test. Never substitute screenshots or stubs for execution.
- Preserve local work. Never reset a repository, replace a project config wholesale, or apply a remote migration as part of init. Keep proposed package names local until ownership is verified. Record the license decision for the owner before public release.
- Generated apps may import runtime libraries such as Better Auth. Never import the editor, compiler, CLI or plugin generators at runtime. Use ordinary named functions, stable paths and minimal dependency changes.
- Generated clients expose only approved public endpoints. Keep DB access, signing keys, session validation and service credentials in server-only Next.js modules. Treat manifests, graph fields and filenames as untrusted inputs. Third-party generator code executes with developer privileges. Start with bundled reviewed plugins.
- New node kinds require a schema, typed ports, example, compiler implementation, diagnostic and positive/negative tests. New API contracts require client and server fixtures. Ignore canvas coordinates during compilation.
- If blocked, state exactly what failed and continue unrelated tests. Final report must include touched areas, executed commands, pending external validation and known risks. Never mark an unchecked gate complete.
