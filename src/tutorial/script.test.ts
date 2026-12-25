import { describe, expect, it, vi } from 'vitest';
import { chapters } from './script';
import { Show, type Ask } from './show';
import { BANK, newStory } from './story';

// The screens of the game look at the page they are on, and a test has none.
vi.hoisted(() => Object.assign(globalThis, { location: { search: '', host: '' }, document: { documentElement: { toggleAttribute: () => false } } }));

/** Answers with the next of these numbers, so that every button gets its turn. */
function clicker(picks: number[]) {
  let turn = 0;
  return (ask: Ask) => {
    const answers = [...ask.choices.map(({ id }) => id), ...ask.inPicture];
    expect(answers.length).toBeGreaterThan(0);
    return answers[picks[turn++ % picks.length]! % answers.length]!;
  };
}

describe('the tour', () => {
  it.each(chapters.map((chapter, index) => [chapter.name, index] as const))('plays "%s" with any answers', async (_, index) => {
    for (const picks of [[0], [1], [2], [3], [0, 1], [1, 0], [2, 1, 0], [0, 2, 1, 3], [1, 2]]) {
      const show = new Show([chapters[index]!], newStory('ship'), { answer: clicker(picks) });
      await show.playFrom(0);
      expect(show.view.mode).toBe('end');
      for (const { from, to } of show.view.coins) {
        for (const id of [from, to]) expect([BANK, ...show.view.game.state.players.map((player) => player.id)]).toContain(id);
      }
    }
  });

  it('knows about how long each chapter is', async () => {
    const wrong: string[] = [];
    for (const chapter of chapters) {
      let said = 0;
      const show = new Show([chapter], newStory('ship'), { answer: clicker([0]) });
      show.subscribe(() => { said = Math.max(said, show.view.said); });
      await show.playFrom(0);
      if (Math.abs(said - chapter.lines) > 2) wrong.push(`${chapter.name} has ${said} lines, not ${chapter.lines}`);
    }
    expect(wrong).toEqual([]);
  });
});
