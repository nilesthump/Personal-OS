import { workoutHistory } from './workout-records';
import type { WorkoutSession } from './health';

export function historyPeriod(workouts: WorkoutSession[], today: string, from: string, to: string, type: string) {
  const history = workoutHistory(workouts, today);
  const types = [...new Set(history.records.map(item => item.workoutType || '未分类'))];
  const records = history.records.filter(item =>
    (!from || item.date >= from) && (!to || item.date <= to) && (!type || (item.workoutType || '未分类') === type));
  const minutes = records.reduce((sum, item) => sum + (item.actualDuration ?? item.duration), 0);
  return { types, records, minutes, count: records.length };
}
