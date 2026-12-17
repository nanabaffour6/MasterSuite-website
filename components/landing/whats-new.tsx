import { ShieldCheck, Users, FileSpreadsheet, LayoutDashboard, ListFilter } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { MASTER_SUITE_BUILD, MASTER_SUITE_VERSION } from '@/lib/site-config';

const releaseHighlights = [
  {
    title: "Clearer Assessment Sheets",
    body: "Assessment components are separated from historical definitions to help prevent repeated CAT columns and incorrect combined totals.",
    icon: ListFilter,
  },
  {
    title: "Historical Configuration Recovery",
    body: "Administrators can preview and recover an affected assessment configuration in Assessment Setup, with a safety backup and audit trail. Unverified records remain protected.",
    icon: ShieldCheck,
  },
  {
    title: "Stronger Marks Protection",
    body: "Original marks, genuine zeros and saved results are preserved. Conflicting historical values remain available for review rather than being silently combined.",
    icon: Users,
  },
  {
    title: "Easier Examination Entry",
    body: "Enter authorised raw examination marks when the marking configuration is verified. The weighted score is calculated in a separate box without changing saved class scores.",
    icon: FileSpreadsheet,
  },
  {
    title: "Desktop and Companion Consistency",
    body: "Use the Host’s intended assessment configuration, with separate historical evidence and protection for pending offline work on the updated Android app.",
    icon: LayoutDashboard,
  },
  {
    title: "Bulk Attendance",
    body: "Record attendance for selected learners and eligible unmarked school dates in Daily Register. Preview the selection before saving; previously recorded days are not overwritten.",
    icon: ListFilter,
  },
  {
    title: "Term Attendance Entry",
    body: "Enter each learner’s days present in one table. MasterSuite calculates days absent and attendance percentage using the verified school calendar and enrolment dates.",
    icon: FileSpreadsheet,
  },
  {
    title: "Attendance on Terminal Reports",
    body: "Daily, bulk and direct term attendance feed the existing report field. Saved direct totals take priority without double counting; protected report editions remain unchanged.",
    icon: ShieldCheck,
  },
  {
    title: "Improved A4 and A5 Bills",
    body: "Print standard and class bills with cleaner A5 spacing and no Thank You closing. Payment instructions and totals remain, and longer bills can continue onto additional pages.",
    icon: FileSpreadsheet,
  },
] as const;

export function WhatsNew() {
  return (
    <section id="whats-new" aria-labelledby="whats-new-heading" className="scroll-mt-24 bg-[#F5FAFF] py-14 sm:py-18">
      <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-sm font-extrabold uppercase text-[#1688E8]">MasterSuite Desktop &amp; Companion · Latest Update</p>
          <h2 id="whats-new-heading" className="mt-3 text-3xl font-black leading-tight text-[#062B55] sm:text-4xl">
            What&apos;s New in MasterSuite {MASTER_SUITE_VERSION} — Build {MASTER_SUITE_BUILD}
          </h2>
        </div>
        <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {releaseHighlights.map((highlight) => {
            const Icon = highlight.icon;
            return (
              <Card data-release-highlight key={highlight.title} className="rounded-[8px] border border-[#DCE8F3] bg-white py-0 shadow-[0_12px_28px_rgb(6_43_85/5%)] ring-0">
                <CardContent className="min-h-56 p-6">
                  <span className="grid size-14 place-items-center rounded-xl bg-gradient-to-br from-[#E4F4FF] to-[#D9E9FF] text-[#087DE2] shadow-sm ring-1 ring-[#C8E2F7]">
                    <Icon aria-hidden="true" className="size-7" strokeWidth={1.8} />
                  </span>
                  <h3 className="mt-4 text-base font-extrabold text-[#062B55]">{highlight.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-[#526B85]">{highlight.body}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}
