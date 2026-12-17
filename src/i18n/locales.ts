/**
 * Re-export the dependency-free locale registry from `model/locales` so both `model/` and `i18n/`
 * share one source of truth without violating `plan.md` §5's acyclic layer rule.
 */
export * from "../model/locales";
