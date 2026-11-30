import { ShieldCheck, Users, FileSpreadsheet, LayoutDashboard, ListFilter } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { MASTER_SUITE_BUILD } from '@/lib/site-config';

const releaseHighlights = [
  {
    title: 'Improved Database Compatibility',
    body: 'Enhanced support for verified older database structures, with stronger upgrade checks and diagnostic information when an upgrade cannot proceed safely.',
    icon: ShieldCheck,
  },
  {
    title: 'Faster Assessment Entry',
    body: 'Press Enter to move to the next student in the same assessment column, or Shift + Enter to move back. Save only changed student scores for more efficient entry.',
    icon: ListFilter,
  },
  {
    title: 'Safer Concurrent Score Saving',
    body: 'Improved protection against conflicting edits helps prevent teachers from accidentally overwriting newer assessment scores.',
    icon: Users,
  },
  {
    title: 'Enhanced Terminal Reports',
    body: 'Improved Preschool, Primary and JHS reports feature larger school logos, aligned student photographs, better spacing and cleaner printing.',
    icon: FileSpreadsheet,
  },
  {
    title: 'Improved BECE Mock Result Slips',
    body: 'Cleaner single-page result slips feature larger logos, aligned photographs where available, QR verification and improved table spacing without page numbers.',
    icon: FileSpreadsheet,
  },
  {
    title: 'Better Printing and Reliability',
    body: 'Improved report preparation for individual and bulk printing, together with stronger database recovery protections and general reliability improvements.',
    icon: LayoutDashboard,
  },
] as const;

export function WhatsNew() {
  return (
    <section id="whats-new" aria-labelledby="whats-new-heading" className="bg-[#F5FAFF] py-14 sm:py-18">
      <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-sm font-extrabold uppercase text-[#1688E8]">MasterSuite Desktop · Latest Update</p>
          <h2 id="whats-new-heading" className="mt-3 text-3xl font-black leading-tight text-[#062B55] sm:text-4xl">
            What&apos;s New in Build {MASTER_SUITE_BUILD}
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
