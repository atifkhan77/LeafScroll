import { useEffect, useRef, useState } from 'react';
import type { Card, Quiz } from '../types.ts';
import { PILLARS } from '../types.ts';
import { isDue } from '../algo.ts';
import { S, answerRecall, hideCard, plant, releaseVine } from '../store.ts';
import { Graft } from './Graft.tsx';
import { VinesOf } from './Vine.tsx';
import { EditCard } from './EditCard.tsx';

export const LEAF = 'M2 32 C2 12 14 3 32 2 C32 20 22 32 2 32 Z';
export const color = (p: string) => ({ '--c': `var(--${p})` }) as any;

export function QuizBox({ q, onAnswer }: { q: Quiz; onAnswer?: (ok: boolean) => void }) {
  const [pick, setPick] = useState(-1);
  const done = pick >= 0;
  return (
    <div class="quiz">
      <p>{q.question}</p>
      <div class="opts">
        {q.options.map((o, i) => (
          <button key={i} class={'opt' + (done && i === q.answerIndex ? ' right' : done && i === pick ? ' wrong' : '')} disabled={done}
            onClick={() => { setPick(i); onAnswer?.(i === q.answerIndex); }}>{o}</button>
        ))}
      </div>
      {done && <p class="said" role="status">{pick === q.answerIndex ? 'That’s it.' : `Not quite. The answer is “${q.options[q.answerIndex]}”.`}</p>}
    </div>
  );
}

/** Recall for a card without a quiz: the reader judges, and gets no verdict. */
function SelfCheck({ onAnswer }: { onAnswer: (ok: boolean) => void }) {
  const [pick, setPick] = useState<boolean | null>(null);
  const b = (ok: boolean, t: string) => <button class="btn" aria-pressed={pick === ok} disabled={pick !== null} onClick={() => { setPick(ok); onAnswer(ok); }}>{t}</button>;
  return <div class="quiz" role="group" aria-label="Still with you?"><p>Still with you?</p><div class="row check">{b(true, 'Yes')}{b(false, 'Not quite')}</div></div>;
}

export function Idea({ card, ask, onTakes, onGone, children }: { card: Card; ask?: boolean; onTakes: () => void; onGone?: () => void; children?: any }) {
  const node = S.nodes.get(card.id);
  // Fixed at first render, so answering does not swap the layout under the reader's finger.
  const [recall] = useState(() => isDue(node, Date.now()));
  const [answered, setAnswered] = useState(false);
  const [ex, setEx] = useState(false);
  const [quiz, setQuiz] = useState(!!ask);
  const [fresh, setFresh] = useState(false); // planted from this card, just now
  const [edit, setEdit] = useState(false);
  const editor = useRef<HTMLButtonElement>(null), edited = useRef(false);
  useEffect(() => { if (edited.current && !edit) editor.current?.focus({ preventScroll: true }); edited.current = edit; }, [edit]);
  const book = S.books.get(card.bookId);
  const takes = S.takes.filter((t) => t.cardId === card.id).length;
  const pinned = node?.takeId && S.takes.find((t) => t.id === node.takeId);
  const open = !recall || answered;
  const answer = (ok: boolean) => { setAnswered(true); answerRecall(card.id, ok); };
  if (edit) return <div class="idea"><EditCard card={card} onDone={() => setEdit(false)} /></div>;
  return (
    <div class="idea">
      <div class="top"><span class={'leaf' + (node ? ' on' : '')} aria-hidden="true"><svg viewBox="0 0 34 34"><path d={LEAF} /></svg></span>{recall ? 'From your tree: do you still have this one?' : PILLARS[card.pillar]}</div>
      <h2>{card.title}</h2>
      {recall && (card.quiz ? <QuizBox q={card.quiz} onAnswer={answer} /> : <SelfCheck onAnswer={answer} />)}
      {open && (
        <>
          <p class={'core' + (card.core.length > 190 ? ' long' : '')} style={recall ? { marginTop: 16 } : undefined}>{card.core}</p>
          {card.mechanism && <p class="why">{card.mechanism}</p>}
          {ex && card.example && <p class="reveal">{card.example}</p>}
          {!recall && quiz && card.quiz && <QuizBox q={card.quiz} />}
          {pinned && <p class="reveal"><b>Your counter-take:</b> {pinned.body}</p>}
          <p class="source"><cite>{book?.title}</cite>{book && book.author !== 'Unknown author' && `, ${book.author}`}</p>
        </>
      )}
      {node && open && <Graft id={card.id} fresh={fresh} onDone={releaseVine} />}
      {node && open && <VinesOf id={card.id} />}
      <div class="acts">
        {!node && <button class="btn main" onClick={() => { setFresh(true); plant(card.id); }}>Plant to tree</button>}
        {node && !recall && !children && <span class="btn" aria-disabled="true">In your tree</span>}
        {open && card.example && !ex && <button class="btn" onClick={() => setEx(true)}>Show an example</button>}
        {open && !recall && card.quiz && !quiz && <button class="btn" onClick={() => setQuiz(true)}>Test yourself</button>}
        {open && <button class="btn quiet" onClick={onTakes}>{takes ? `${takes} counter-take${takes > 1 ? 's' : ''}` : 'Add a counter-take'}</button>}
        {open && <button ref={editor} class="btn quiet" onClick={() => setEdit(true)}>Edit card</button>}
        {!node && <button class="btn quiet" onClick={() => { hideCard(card.id); onGone?.(); }}>Not a good idea</button>}
        {children}
      </div>
    </div>
  );
}
