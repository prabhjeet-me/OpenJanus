import { AssertionError } from 'node:assert';
import { it } from 'vitest';

/** BUGS=1: known-bug tests assert the correct behaviour, so every open bug shows as a red test */
const STRICT = process.env.BUGS === '1';

/**
 * A confirmed, still open bug (docs/testing/bugs-*.md). `scenario` sets up and
 * runs the case and must succeed; it returns the check of the CORRECT
 * behaviour, which currently fails. So:
 *
 * - while the bug is open the test passes, and the title says BUG;
 * - once it is fixed the test fails and asks to be turned into a normal it();
 * - a broken setup is never mistaken for the bug.
 */
export function knownBug(
  id: string,
  title: string,
  scenario: () => Promise<() => void | Promise<void>>,
) {
  it(`[${id}, open] ${title}`, async () => {
    const check = await scenario();
    if (STRICT) return check();
    try {
      await check();
    } catch (e) {
      if (e instanceof AssertionError || (e as Error).name === 'AssertionError')
        return;
      throw e;
    }
    throw new Error(
      `${id} looks fixed: replace knownBug('${id}', …) with a normal it()`,
    );
  });
}
