import type { PickerList } from './contracts';

type Round = { options: string[]; chosen: string[] };
export type Rounds = Record<string, Round | undefined>;

function chosen(list: PickerList, rounds: Rounds) {
  const round = rounds[list.id];
  return round?.options?.length === list.options.length &&
    round.options.every((item, index) => item === list.options[index]) ? round.chosen : [];
}

export function remainingChoices(list: PickerList, rounds: Rounds) {
  const remaining = new Set(list.options);
  for (const value of chosen(list, rounds)) remaining.delete(value);
  return [...remaining];
}

export function finishChoice(list: PickerList, rounds: Rounds, result: string): Rounds {
  if (!remainingChoices(list, rounds).includes(result)) return rounds;
  return { ...rounds, [list.id]: { options: list.options.slice(), chosen: [...chosen(list, rounds), result] } };
}
