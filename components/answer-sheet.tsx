import { shownKey } from "@/lib/format";
import { questionQuarters } from "@/lib/scoring";

const OPTIONS = ["A", "B", "C", "D"];

/** Every question as it looks on the paper sheet: the candidate's bubble and, if given, the right one. */
export function AnswerSheet({ answers, answerKey }: { answers: string; answerKey?: string[] }) {
  return (
    <div className="mt-4">
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600">
        {answerKey ? (
          <>
            <li className="flex items-center gap-1.5"><span className="bubble bubble-right" /> Right</li>
            <li className="flex items-center gap-1.5"><span className="bubble bubble-wrong" /> Wrong</li>
            <li className="flex items-center gap-1.5"><span className="bubble bubble-key" /> Answer in the key</li>
          </>
        ) : (
          <>
            <li className="flex items-center gap-1.5"><span className="bubble bubble-filled" /> Marked</li>
            <li className="flex items-center gap-1.5"><span className="rounded bg-amber-200 px-1.5 py-0.5 font-semibold text-amber-950">?</span> Could not be read</li>
          </>
        )}
      </ul>
      <ol className="mt-4 columns-2 gap-x-6 text-xs sm:columns-3 lg:columns-5">
        {answers.split("").map((answer, i) => {
          const key = answerKey?.[i];
          const right = key ? questionQuarters(answer, key) > 0 : false;
          return (
            <li key={i} className={`flex break-inside-avoid items-center gap-1 rounded py-1 ${i % 5 === 4 ? "mb-2" : ""}`}>
              <span className="w-7 text-right text-slate-500 tabular-nums">{i + 1}</span>
              <span className="sr-only">
                {answer === "-" ? "blank" : answer === "?" ? "could not be read" : answer}
                {key && `, key ${shownKey(key)}`}
              </span>
              <span aria-hidden="true" className="ml-1 flex items-center gap-1">
                {OPTIONS.map((option) => {
                  const marked = option === answer;
                  const tone = marked ? (key ? (right ? "bubble-right" : "bubble-wrong") : "bubble-filled") : key === "*" || key?.includes(option) ? "bubble-key" : "";
                  return <span key={option} className={`bubble ${tone}`}>{option}</span>;
                })}
                {answer === "?" && <span className="rounded bg-amber-200 px-1.5 py-0.5 font-semibold text-amber-950">?</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
