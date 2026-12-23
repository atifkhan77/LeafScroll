// Someone in danger should be pointed to a person, not a book card. Checked on the device before any matching.
const SIGNS = /\b(suicid\w*|kill(ing)? myself|end(ing)? my (own )?life|end it all|tak(e|ing) my (own )?life|want(ed)? to die|wanna die|wish i (was|were) dead|better off dead|don'?t want to (be alive|live|wake up|exist)( any ?more)?(?! (with|in|near|at|here|there|alone|together))|no reason to (live|go on)|(hurt|harm|cut)(ing|ting)? myself|self[- ]?harm\w*)\b/i;
export const inCrisis = (q: string) => SIGNS.test(q.replace(/[’‘]/g, "'"));
