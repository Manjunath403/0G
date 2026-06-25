"use client";

import { Bell, Check, HeartPulse } from "lucide-react";
import { Button } from "@/components/ui";

export function WatchMock({ message }: { message: string }) {
  const vibrate = () => {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate([160, 80, 160]);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[260px] rounded-[42px] border-[10px] border-[#24201c] bg-[#1f1c19] p-4 text-[#fff8eb] shadow-[0_24px_70px_rgba(36,32,28,0.25)]">
      <div className="rounded-[30px] bg-[#fff8eb] p-4 text-[#24201c]">
        <div className="flex items-center justify-between">
          <span className="grid size-10 place-items-center rounded-full bg-[#bc6f55]/16 text-[#bc6f55]">
            <HeartPulse size={18} />
          </span>
          <span className="text-xs font-bold">11:42</span>
        </div>
        <p className="mt-4 text-xs font-bold uppercase tracking-[0.22em] text-[#bc6f55]">CareGrid Alert</p>
        <p className="mt-2 text-sm leading-5">{message}</p>
        <div className="mt-4 flex flex-col gap-2">
          <Button className="h-9 min-h-0 w-full min-w-0 gap-1.5 px-3 text-xs leading-none" onClick={vibrate}>
            <Bell className="shrink-0" size={13} />
            <span className="min-w-0">Vibrate</span>
          </Button>
          <Button variant="secondary" className="h-9 min-h-0 w-full min-w-0 gap-1.5 px-3 text-xs leading-none">
            <Check className="shrink-0" size={13} />
            <span className="min-w-0">Acknowledge</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
