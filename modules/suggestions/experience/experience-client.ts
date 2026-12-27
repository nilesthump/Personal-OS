import { validateSuggestionSnapshot } from '../suggestion-validation';
import type { ProactiveDesktopApi, ProactiveResponse } from './experience-types';
async function response(result: Promise<ProactiveResponse>) {
  const value = await result;
  if (!value.ok) throw new Error(value.error.message);
  return { snapshot: validateSuggestionSnapshot(value.snapshot), draft: value.draft, check: value.check };
}
export function createProactiveClient(api: ProactiveDesktopApi) {
  return Object.freeze({
    archive: api.archive
      ? (...args: Parameters<NonNullable<ProactiveDesktopApi['archive']>>) => response(api.archive!(...args))
      : undefined,
    getSnapshot: () => response(api.getSnapshot()), refresh: (...args: Parameters<ProactiveDesktopApi['refresh']>) => response(api.refresh(...args)),
    checkRecent: api.checkRecent
      ? (...args: Parameters<NonNullable<ProactiveDesktopApi['checkRecent']>>) => response(api.checkRecent!(...args))
      : undefined,
    checkSuggestions: (...args: Parameters<ProactiveDesktopApi['checkSuggestions']>) => response(api.checkSuggestions(...args)),
    updatePolicy: (...args: Parameters<ProactiveDesktopApi['updatePolicy']>) => response(api.updatePolicy(...args)),
    checkLate: api.checkLate
      ? (...args: Parameters<NonNullable<ProactiveDesktopApi['checkLate']>>) => response(api.checkLate!(...args))
      : undefined,
    ignore: (...args: Parameters<ProactiveDesktopApi['ignore']>) => response(api.ignore(...args)),
    snooze: (...args: Parameters<ProactiveDesktopApi['snooze']>) => response(api.snooze(...args)),
    resumePlanning: api.resumePlanning
      ? (...args: Parameters<NonNullable<ProactiveDesktopApi['resumePlanning']>>) => response(api.resumePlanning!(...args))
      : undefined,
    preparePlanning: (...args: Parameters<ProactiveDesktopApi['preparePlanning']>) => response(api.preparePlanning(...args)),
  });
}
