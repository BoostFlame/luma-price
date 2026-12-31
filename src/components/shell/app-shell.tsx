import { Suspense, type ReactNode } from "react";

import type { Locale } from "@/i18n/routing";

import { OfflineBanner } from "./page-states";
import { HeaderSkeleton, ShellHeader, ShellTabs } from "./shell-header";

type Props = { locale: Locale; children: ReactNode };

/** The frame of every signed-in page: header, the page, and the phone's tabs. */
export function AppShell({ locale, children }: Props) {
  return (
    <>
      <Suspense fallback={<HeaderSkeleton locale={locale} />}>
        <ShellHeader locale={locale} />
      </Suspense>
      <main className="flex flex-1 flex-col gap-4 px-4.5 pt-5 pb-8 md:px-[clamp(24px,2.5vw,32px)]">
        {/* It reads the path, which isn't known while prerendering. */}
        <Suspense>
          <OfflineBanner />
        </Suspense>
        {children}
      </main>
      <Suspense>
        <ShellTabs locale={locale} />
      </Suspense>
    </>
  );
}
