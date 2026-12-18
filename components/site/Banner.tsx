// The picture at the top of Explore: the five subjects as tiles on a sheet of paper, and his path from one to the next.
import { Mascot } from "@/components/guide/Mascot";
import { SUBJECTS } from "@/lib/catalog";
import { Path, SUBJECT_BG, SubjectMark } from "./Decor";

/** Where each tile sits in the 416 by 224 picture. */
const AT = [[16, 30], [120, 120], [196, 16], [292, 104], [336, 8]] as const;

export function Banner() {
  return (
    <div aria-hidden className="relative hidden h-56 w-[26rem] rounded-[14px] border-2 border-ink bg-card lg:block">
      <div className="paper absolute inset-2 rounded-[8px] bg-transparent" />
      <Path w={416} h={224} className="absolute inset-0" d="M58 74 C 90 150, 120 170, 160 160 S 220 70, 238 58 S 300 160, 334 146 S 360 70, 372 60" />
      {SUBJECTS.map((s, i) => (
        <span key={s} className={`absolute grid h-[4.5rem] w-[4.5rem] place-items-center rounded-[10px] border-2 border-ink text-ink ${SUBJECT_BG[s]}`} style={{ left: AT[i][0], top: AT[i][1] }}>
          <SubjectMark subject={s} size={46} />
        </span>
      ))}
      <span className="absolute" style={{ left: 380, top: 66 }}><Mascot face="curious" size={40} /></span>
    </div>
  );
}
