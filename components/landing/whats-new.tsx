import {
  CalendarCheck,
  CalendarClock,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  ListFilter,
  ReceiptText,
  ShieldCheck,
  WalletCards,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { MASTER_SUITE_BUILD, MASTER_SUITE_VERSION } from '@/lib/site-config';

const releaseHighlights = [
  {
    title: 'Simpler Attendance',
    body: 'Tick who is present, then save. Mark many days at once from a calendar, and set holidays and mid-term breaks once for the whole school.',
    icon: CalendarCheck,
  },
  {
    title: 'Attendance on Report Cards',
    body: 'Report cards show days present out of the term’s school days, such as 60 / 69. Students added late can be corrected so the whole term can be entered.',
    icon: ClipboardCheck,
  },
  {
    title: 'Terms That Change by Themselves',
    body: 'Administrators are reminded a week before a term ends, and the next term starts on its start date. A new academic year waits until students are promoted.',
    icon: CalendarClock,
  },
  {
    title: 'Student Bills for Next Term',
    body: 'Make bills for one student, a class or the whole school in A4 or A5. Choose what each student pays for. Money still owed is added to the bill.',
    icon: ReceiptText,
  },
  {
    title: 'Your Own Grading Scale',
    body: 'Use the scale your school wants, including 1 to 9 and competency bands. Only Administrators can change it.',
    icon: ListFilter,
  },
  {
    title: 'Clearer Marks and Report Cards',
    body: 'Marks not entered show a dash, not zero. Promotion shows only on third term reports, and teachers can correct saved marks using the Excel sheet.',
    icon: FileSpreadsheet,
  },
  {
    title: 'Better Mock and BECE Results',
    body: 'New mocks use four core subjects plus the best two others. Predictions and SHS Placement wait until there are enough results.',
    icon: GraduationCap,
  },
  {
    title: 'Correct Fees and Payroll',
    body: 'Old debts and credits follow each student into the next term. Approved payslips and Bank Advice keep the bank details used that month.',
    icon: WalletCards,
  },
  {
    title: 'Safer Records',
    body: 'Set a daily backup to a USB drive or synced folder. MasterSuite warns you before unsaved work is lost, and staff see only the pages they can use.',
    icon: ShieldCheck,
  },
] as const;

export function WhatsNew() {
  return (
    <section id="whats-new" aria-labelledby="whats-new-heading" className="scroll-mt-24 bg-[#F5FAFF] py-14 sm:py-18">
      <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-sm font-extrabold uppercase text-[#1688E8]">MasterSuite Desktop · Latest Update</p>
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
