import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "GRID event viewer",
  description: "A simple local viewer for GRID event data.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="en"><body>{children}</body></html>;
}
