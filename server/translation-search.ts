export type SearchText = {key:string; original:string; title:string; fullZh?:string; topic:string};

const han = /\p{Script=Han}/u;
// Keep digits as part of product codes and version numbers. A CJK/Latin
// boundary counts as a word break even when there is no intervening space.
function words(value:string):string[] {
  return value.normalize("NFKC").toLowerCase()
    .replace(/\b([a-z]{2,5})[-‐‑](?=\d{1,2}(?!\d))/g,"$1")
    .match(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{N}\p{M}])+(?:\.\d+)*/gu) ?? [];
}
const join = (tokens:string[]) => tokens.join(" ").replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu,"");
const normalize = (value:string) => join(words(value));
const needle = (term:string) => (han.test(term[0]) ? "" : " ") + term + (han.test(term.at(-1)!) ? "" : " ");
const meaningful = (term:string) => term.length >= 2 && !/^(?:the|of|in|what|how|is|are|to|and|for|on|是否|如何|哪些|什么|怎样|的|与|和)$/u.test(term);

function forms(text:string) {
  const values = new Set([normalize(text)]);
  // Only use an acronym actually supplied in the terminology entry.
  const parts = /^(.+?)\s*\(([A-Z][A-Z0-9-]{1,17})\)$/.exec(text.normalize("NFKC").trim());
  if (parts) {
    values.add(normalize(parts[1]));
    values.add(normalize(parts[2]));
  }
  return [...values].filter(meaningful);
}

function vocabulary(terms:readonly {source:string;zh:string}[]) {
  const alternatives = new Map<string,Set<string>>();
  const senses = new Map<string,Set<string>>();
  const phrases = new Map<string,string[]>();
  for (const {source,zh} of terms) {
    const from = forms(source), to = forms(zh);
    if (!from.length || !to.length) continue;
    const names = new Set([...from,...to]);
    for (const name of names) {
      const group = alternatives.get(name) ?? new Set<string>();
      for (const other of names) if (other !== name) group.add(other);
      alternatives.set(name,group);
      if (from.includes(name)) {
        const meanings = senses.get(name) ?? new Set<string>();
        meanings.add(to[0]);
        senses.set(name,meanings);
      }
    }
  }
  // Some publications give the long form and abbreviation as separate
  // entries. Join them only when both the Chinese sense and initials agree.
  for (const [name, aliases] of alternatives) {
    if (!han.test(name)) continue;
    for (const phrase of aliases) {
      if (!phrase.includes(" ") || han.test(phrase)) continue;
      const initials = phrase.split(" ").map(token => token[0]).join("");
      if (!aliases.has(initials) || senses.get(initials)?.size !== 1) continue;
      alternatives.get(initials)?.add(phrase);
      alternatives.get(phrase)?.add(initials);
    }
  }
  for (const name of alternatives.keys()) {
    const first = name[0];
    const list = phrases.get(first) ?? [];
    list.push(name);
    phrases.set(first,list);
  }
  for (const list of phrases.values()) list.sort((a,b)=>b.length-a.length);
  return {
    longest(text:string, offset:number) {
      return phrases.get(text[offset])?.find(name => {
        if (!text.startsWith(name,offset)) return false;
        const next = text[offset+name.length];
        return !next || next === " " || han.test(name.at(-1)!);
      });
    },
    needles(term:string) {
      const synonyms = [...(alternatives.get(term) ?? [])];
      // An ambiguous abbreviation is still searchable literally. It cannot
      // be used to infer which of several translations a question meant.
      const safe = (name:string) => (senses.get(name)?.size ?? 0) <= 1;
      return [needle(term), ...(safe(term) ? synonyms.filter(safe).map(needle) : [])];
    },
  };
}

const chinese = new Intl.Segmenter("zh",{granularity:"word"});
const particles = new Set(["的","与","和","及","在","中","对","了","是","如何","怎样","是否","哪些","什么"]);
function concepts(tokens:string[], lexicon:ReturnType<typeof vocabulary>) {
  // Preserve explicit Chinese search words. Greedy dictionary matching can
  // also combine several English tokens into one bilingual phrase.
  const text = tokens.join(" "), result = new Set<string>();
  for (let pos=0;pos<text.length;) {
    if (text[pos] === " ") { pos++; continue; }
    const phrase = lexicon.longest(text,pos);
    if (phrase) { result.add(phrase); pos += phrase.length; continue; }
    let end = pos+1;
    while (end<text.length && text[end]!==" " && !(han.test(text[end]) && lexicon.longest(text,end))) end++;
    const part = text.slice(pos,end);
    if (han.test(part)) {
      for (const {segment} of chinese.segment(part)) if (!particles.has(segment)) result.add(segment);
    } else result.add(part);
    pos = end;
  }
  return [...result].map(word => lexicon.needles(word));
}

/** Search within one caller-authorized revision. No fetches, model calls,
 * cross-row evidence joins or mutation of the supplied titles. */
export function buildTranslationSearch(rows:SearchText[],terms:readonly {source:string;zh:string}[]):(query:string,limit:number)=>string[] {
  const lexicon = vocabulary(terms);
  const index = rows.map(row => {
    const fields = [row.original,row.fullZh || "",row.title].map(text=>" "+normalize(text)+" ");
    const topic = " "+normalize(row.topic)+" ";
    return {key:row.key, fields, topic, body:fields.join("\n")};
  });
  return (query,limit) => {
    if (!Number.isSafeInteger(limit) || limit < 1) return [];
    const tokens = words(query);
    const normalized = join(tokens);
    if (!meaningful(normalized)) return [];
    const full = " "+normalized+" ", literal = needle(normalized);
    const wanted = concepts(tokens,lexicon);
    const scores = new Map<string,number>();
    for (const row of index) {
      let score = 0;
      const exact = row.fields.indexOf(full);
      if (exact >= 0) score = 1000 - exact;
      else if (row.body.includes(literal)) score = 800;
      else if (wanted.length) {
        // AND across concepts. Aliases are local to one term; translated
        // titles cannot silently drop years or scientific identifiers.
        let total = 0;
        for (const [word,...aliases] of wanted) {
          if (row.body.includes(word)) total += 6;
          else if (aliases.some(alias => row.body.includes(alias))) total += 4;
          else if (row.topic.includes(word)) total += 2;
          else if (aliases.some(alias => row.topic.includes(alias))) total += 1;
          else { total = 0; break; }
        }
        score = 100 * total / wanted.length;
      }
      if (score > (scores.get(row.key) ?? 0)) scores.set(row.key,score);
    }
    // Stable tie order follows the discovery catalogue's original ranking.
    return [...scores].sort((a,b)=>b[1]-a[1]).slice(0,limit).map(([key])=>key);
  };
}
