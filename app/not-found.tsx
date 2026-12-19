import Link from "next/link";
import { PageTitle } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="space-y-6">
      <PageTitle title="This page could not be found">The address may be wrong, or the page is not yours to open.</PageTitle>
      <Link href="/" className="button">Go to the start page</Link>
    </div>
  );
}
