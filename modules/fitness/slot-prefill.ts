import { HEALTH_RULES, type FreeWindow } from './health';

export function slotPrefill(slot: FreeWindow, preferred: number) {
  return {
    date: slot.date, startTime: slot.startTime,
    duration: Math.min(slot.minutes, HEALTH_RULES.training.maxMinutes, Math.max(HEALTH_RULES.training.minimum, preferred)),
  };
}
