# Contributing

## Guidelines

1. **Atomic commits** — each commit should represent one logical change.
2. **TypeScript** — strict mode, no `as any`, no `@ts-ignore`.
3. **Python** — ruff-formatted, typed, modern patterns.
4. **Tests** — add tests for new functionality; run existing tests before pushing.
5. **PRs** — squash before merging; keep the history clean.

## Development

```bash
cd angelos
npm install
npm run dev    # tsx watch mode
npm run build  # compile TypeScript
```

## Code Review

All changes go through review. Expect adversarial QA on correctness, security, and type safety.
