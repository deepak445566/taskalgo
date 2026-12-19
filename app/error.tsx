"use client";

import { PageTitle } from "@/components/ui";

export default function ErrorPage() {
  return (
    <div className="space-y-6">
      <PageTitle title="This page could not be loaded">Nothing you saved is lost. Please try again.</PageTitle>
      <button type="button" className="button" onClick={() => window.location.reload()}>
        Try again
      </button>
    </div>
  );
}
