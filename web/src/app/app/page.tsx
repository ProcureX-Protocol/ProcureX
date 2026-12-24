import { Suspense } from "react";
import { ProcureXApp } from "@/components/ProcureXApp";

export default function AppPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
      <ProcureXApp initialTab="explore" />
    </Suspense>
  );
}
