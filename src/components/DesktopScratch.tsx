import { phoneRequest } from "../phoneClient";
import { onAppEvent } from "../events";
import { useEffect, useState } from "react";
import { ScratchPanel } from "../../shared/ScratchPanel";
import { readScratches, writeScratch } from "../scratchStore";

function load() {
  try { return readScratches(); } catch { return null; }
}

export function DesktopScratch() {
  const [rows, setRows] = useState(load);
  useEffect(() => {
    const refresh = () => setRows(load());
    return onAppEvent("ack-scratches-changed", () => refresh());
  }, []);
  return <ScratchPanel entries={rows ?? []} locked={!rows} save={writeScratch} fetchPhoto={id => phoneRequest("scratch_photo", {id})} />;
}
