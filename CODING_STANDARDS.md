# Coding standards

Read at review time, by `code-review` and by the owner. Each rule is a judgement call that lint and tests miss; a rule a tool can check belongs in the tool. Check every rule against every changed file it applies to.

## A global listener registers once per mount

A listener on `window` or `document` (`keydown`, `resize`, `visibilitychange`, …) is added in an effect with no dependencies and removed in its cleanup. The handler reads props and state that change through `useEffectEvent`, and checks them when the event comes.

Why: an effect that depends on changing state tears the listener down and adds it again in a passive effect, after paint. An event in that gap reaches no listener and is lost. In the Switch (#9) a Turn key pressed right after the cube went did nothing, which showed up only as a flaky e2e under load. `useWindowEvent` (`apps/site/src/use-window-event.ts`) is the pattern.

## An e2e test waits on an observable state

Every wait in an e2e test names the state the next step needs: a web-first assertion (`await expect(locator).toBeVisible()`, `toHaveText`, `toHaveAttribute`), `page.waitForURL`, or `expect.poll` on a value the page exposes. The literal `waitForTimeout` is a lint matter (#48); review catches the disguised fixed wait: a sleep inside a helper, a retry loop with a timer, `networkidle`, or a wait on some state other than the one the next step depends on.

Why: a fixed wait is a guess at how long the app takes. Under load (CI, a stress run) the guess is short and the test flakes; on a fast machine it is long and every run pays for it. A state wait is as long as the app needs and no longer.

An e2e test asserts no duration: no ms bound and no `frameBudget`. For a motion it asserts that it happens, the order of its steps, and the settled state (ADR-0009). Why: CI draws WebGL in software, a frame or two a second, so a bound there is a guess too; smoothness is measured on a real GPU with `pnpm frames:check`.
