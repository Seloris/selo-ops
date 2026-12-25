const ANSWER_MS = 1_000;

// A question to the disk that never blocks the API: a mapped drive offline may take minutes to answer, taken as « no » past
// the wait, and asked no second time meanwhile, since each question holds one of the process's few file threads.
export function createDiskProbe(ask: (path: string) => Promise<boolean>, answerMs = ANSWER_MS): (path: string) => Promise<boolean> {
  const asked = new Map<string, Promise<boolean>>();
  return (path) => {
    let answer = asked.get(path);
    if (answer === undefined) {
      answer = ask(path)
        .catch(() => false)
        .finally(() => asked.delete(path));
      asked.set(path, answer);
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<boolean>((done) => (timer = setTimeout(() => done(false), answerMs)));
    return Promise.race([answer, late]).finally(() => clearTimeout(timer));
  };
}
