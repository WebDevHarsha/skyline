import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'VCT player lookup',
  description: 'Find VCT players who used the Operator or played Fade.',
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="en"><body>{children}</body></html>
}
