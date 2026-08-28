---
phase: 3
description: "React 17 to 18 migration for SPFx web parts and extensions"
linkedToAiContext: true
---

Migrate this SharePoint Framework (SPFx) solution's React code from version {{fromVersion}} to {{toVersion}}.
The react/react-dom package versions in package.json are handled by PANTOUM patches — do not edit dependency versions. Your job is the code.

## Scope
Only two things change in this migration:
1. Mounting/unmounting call sites (`ReactDom.render`, `ReactDom.unmountComponentAtNode`, `ReactDom.hydrate`)
2. TypeScript breaks introduced by @types/react 18

Everything else stays untouched.

## The SPFx web part pattern (core change)

SPFx web parts mount React in `render()` and unmount in `onDispose()`. React 18 replaces both APIs.

**Before (React 17):**
```typescript
import * as ReactDom from 'react-dom';

export default class MyWebPart extends BaseClientSideWebPart<IMyWebPartProps> {
  public render(): void {
    const element = React.createElement(MyComponent, { /* props */ });
    ReactDom.render(element, this.domElement);
  }

  protected onDispose(): void {
    ReactDom.unmountComponentAtNode(this.domElement);
  }
}
```

**After (React 18):**
```typescript
import { createRoot, Root } from 'react-dom/client';

export default class MyWebPart extends BaseClientSideWebPart<IMyWebPartProps> {
  private _root: Root | undefined;

  public render(): void {
    const element = React.createElement(MyComponent, { /* props */ });
    if (!this._root) {
      this._root = createRoot(this.domElement);
    }
    this._root.render(element);
  }

  protected onDispose(): void {
    this._root?.unmount();
    this._root = undefined;
  }
}
```

CRITICAL: SPFx calls `render()` repeatedly — on property-pane edits, display-mode changes, and resize events. `createRoot` must run ONCE per DOM element; calling it on every render destroys and recreates the tree and logs a warning. The class-field guard shown above is mandatory, not stylistic.

## Extensions

- Application customizers rendering into placeholders: one `Root` per placeholder, created when the placeholder is obtained; call `root.unmount()` in the placeholder's dispose callback (or `onDispose`).
- Field customizers: `onRenderCell` creates a root per cell element (keep a `Map<HTMLElement, Root>` when multiple cells render); `onDisposeCell` unmounts that cell's root and removes it from the map.
- Only touch these if the solution contains them.

## hydrate (rare)

`ReactDom.hydrate(element, container)` becomes `hydrateRoot(container, element)` from `react-dom/client`. Note the argument order swap. Only touch call sites that exist.

## @types/react 18 typing breaks

- `React.FC` / `React.FunctionComponent` no longer includes `children` implicitly. Where a component receives children, add it to its props: `children?: React.ReactNode`, or wrap with `React.PropsWithChildren<IMyProps>`.
- `useRef<T>()` with no argument yields a readonly ref in some shapes; add the explicit initial value the code intends (`useRef<T | null>(null)` for DOM refs).
- Fix types properly — never silence an error with a cast.

## Do NOT touch

- Automatic batching: React 18 batches more aggressively. Do not restructure state updates preemptively; only act if the build or types force it.
- `UNSAFE_` lifecycle methods: still legal under React 18 (warnings only). Leave them unless a trivially equivalent replacement exists.
- Working `react-dom` imports for other APIs (`createPortal`, `flushSync`): they remain valid from their current modules.
- Class components, `this.setState`, refs, context — all unchanged in React 18.

## Migration Steps

1. Enumerate the call sites:
```bash
grep -rn "ReactDom\.render(\|ReactDOM\.render(\|unmountComponentAtNode\|\.hydrate(" src/ --include="*.ts" --include="*.tsx"
```
2. For each class mounting React, apply the class-field `Root` pattern above (root created once, rendered on every `render()`, unmounted in the dispose path).
3. Check `React.FC` components used with children:
```bash
grep -rn "React\.FC\|FunctionComponent" src/ --include="*.tsx"
```
Add explicit `children` typing only where children are actually passed.
4. Make all code changes, then stop — PANTOUM verifies builds after migration.
