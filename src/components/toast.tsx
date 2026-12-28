"use client";

import { useCallback, useEffect, useState } from "react";

import { noticeClass } from "@/components/ui";

type ToastNotice = { message: string; error: boolean };

export function useToast() {
  const [notice, setNotice] = useState<ToastNotice | null>(null);

  const showToast = useCallback((message: string, error = false) => {
    setNotice({ message, error });
  }, []);
  const clearToast = useCallback(() => setNotice(null), []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(clearToast, 4000);
    return () => window.clearTimeout(timer);
  }, [notice, clearToast]);

  return { notice, showToast, clearToast };
}

export function Toast({ notice }: { notice: ToastNotice | null }) {
  if (!notice) return null;

  return (
    <div
      className={`pointer-events-none fixed top-[max(1rem,env(safe-area-inset-top))] right-4 z-[70] !mb-0 w-[min(360px,calc(100%_-_32px))] shadow-[0_8px_24px_rgb(62_67_48_/_16%)] ${noticeClass(notice.error)}`}
      role={notice.error ? "alert" : "status"}
    >
      {notice.message}
    </div>
  );
}
