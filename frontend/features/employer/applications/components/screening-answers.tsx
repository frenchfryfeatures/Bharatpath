import type { ScreeningAnswerView } from "@/store/employer/applications/applications.api";

/** The candidate's answers, with the wording they were asked (kept on the
 * application, so editing the job later never changes what they mean). */
export function ScreeningAnswers({ answers }: { answers: ScreeningAnswerView[] }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-[#151b2b]">Screening answers</h3>
      <ol className="flex flex-col gap-3">
        {answers.map((item, index) => (
          <li
            key={item.questionId}
            className="rounded-[10px] border border-[#e1e5ea] bg-[#fbfcfd] px-3.5 py-3"
          >
            <p className="text-[12px] font-semibold leading-[17px] text-[#283247]">
              {index + 1}. {item.question}
              {item.mandatory ? null : (
                <span className="font-normal text-[#7b8493]"> (optional)</span>
              )}
            </p>
            {item.answer === null ? (
              <p className="mt-1 text-[13px] italic text-[#7b8493]">Skipped</p>
            ) : Array.isArray(item.answer) ? (
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {item.answer.map((choice) => (
                  <li
                    key={choice}
                    className="rounded-full bg-[#eef0f4] px-2.5 py-1 text-[12px] font-medium text-[#151b2b]"
                  >
                    {choice}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-[#151b2b]">
                {item.answer}
              </p>
            )}
            {item.options.length > 0 && item.type !== "YES_NO" ? (
              <p className="mt-1.5 text-[11px] text-[#7b8493]">
                Options shown: {item.options.join(", ")}
              </p>
            ) : null}
            {item.meetsKnockout === false ? (
              <p className="mt-1.5 text-[11px] font-semibold text-[#9a5b00]">
                Not one of the answers you were looking for
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
