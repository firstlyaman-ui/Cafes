import React, { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { Btn } from "@/components/ui";
import { scanMenuPhoto, type ScannedMenuItem } from "@/lib/api";
import { money } from "@/lib/format";
import type { StoreResult } from "@/lib/store";
import { emptyItem } from "@/lib/store";
import { colors } from "@/lib/theme";
import type { MenuCategory, MenuItem } from "@/lib/types";
import { Check } from "@/components/Icon";

const MAX_SIDE = 1600;

/** Read a picked photo, shrink it to at most 1600px and return base64 JPEG (web only). */
function shrinkImage(file: File): Promise<{ imageBase64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Could not read the photo");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
        resolve({ imageBase64: dataUrl.split(",")[1] || "", mimeType: "image/jpeg" });
      } catch (e) {
        reject(e);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That file isn't a photo this browser can open"));
    };
    img.src = url;
  });
}

function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.setAttribute("capture", "environment");
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
}

/**
 * Owner tool: photograph a paper menu, let AI read it into draft items,
 * tick the ones to keep, then add them through the normal store calls.
 */
export function MenuScanner({
  slug,
  ownerPin,
  currency,
  categories,
  addCategory,
  upsertItem,
  onMessage,
}: {
  slug: string;
  ownerPin: string;
  currency: string;
  categories: MenuCategory[];
  addCategory: (name: string) => Promise<StoreResult & { id?: string }>;
  upsertItem: (item: MenuItem) => Promise<StoreResult>;
  onMessage: (kind: "ok" | "err", text: string) => void;
}) {
  const [busy, setBusy] = useState<"" | "reading" | "adding">("");
  const [drafts, setDrafts] = useState<ScannedMenuItem[]>([]);
  const [keep, setKeep] = useState<boolean[]>([]);

  if (Platform.OS !== "web") return null;

  const scan = async () => {
    const file = await pickFile();
    if (!file) return;
    setBusy("reading");
    try {
      const body = await shrinkImage(file);
      const r = await scanMenuPhoto(slug, body, ownerPin);
      setDrafts(r.items);
      setKeep(r.items.map((i) => i.price > 0));
      if (!r.items.length) onMessage("err", "No menu items found in that photo. Try a sharper, straight-on shot.");
    } catch (e) {
      onMessage("err", e instanceof Error ? e.message : "Could not read the menu");
    } finally {
      setBusy("");
    }
  };

  const addPicked = async () => {
    setBusy("adding");
    const catIds = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c.id]));
    let added = 0;
    let failed = 0;
    try {
      for (let i = 0; i < drafts.length; i++) {
        if (!keep[i]) continue;
        const d = drafts[i];
        const catKey = (d.category || "Menu").trim().toLowerCase();
        let catId = catIds.get(catKey);
        if (!catId) {
          const r = await addCategory(d.category || "Menu");
          if (!r.ok || !r.id) {
            failed++;
            continue;
          }
          catId = r.id;
          catIds.set(catKey, catId);
        }
        const r = await upsertItem({ ...emptyItem(catId), name: d.name, description: d.description, price: d.price });
        if (r.ok) added++;
        else failed++;
      }
      setDrafts([]);
      setKeep([]);
      onMessage(failed ? "err" : "ok", `Added ${added} item${added === 1 ? "" : "s"}${failed ? `, ${failed} could not be saved` : ""}.`);
    } finally {
      setBusy("");
    }
  };

  const picked = keep.filter(Boolean).length;

  return (
    <View style={styles.card}>
      <Text style={styles.section}>Scan a paper menu</Text>
      <Text style={styles.muted}>
        Take or pick a photo of your printed menu. AI reads it into draft items, and nothing is saved until you add them.
      </Text>
      <Btn
        label={busy === "reading" ? "Reading the menu…" : drafts.length ? "Scan another photo" : "Scan menu photo"}
        variant="gold"
        disabled={!!busy}
        onPress={() => void scan()}
      />
      {drafts.length ? (
        <>
          {drafts.map((d, i) => (
            <Pressable
              key={`${d.category}|${d.name}|${i}`}
              onPress={() => setKeep((k) => k.map((v, j) => (j === i ? !v : v)))}
              style={styles.row}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: !!keep[i] }}
            >
              <View style={[styles.box, keep[i] && styles.boxOn]}>{keep[i] ? <Check size={14} color={colors.white} strokeWidth={3} /> : null}</View>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{d.name}</Text>
                <Text style={styles.muted}>
                  {d.category}
                  {d.description ? ` · ${d.description}` : ""}
                </Text>
              </View>
              <Text style={[styles.price, !d.price && { color: colors.danger }]}>
                {d.price ? money(d.price, currency) : "No price"}
              </Text>
            </Pressable>
          ))}
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <Btn
              label={busy === "adding" ? "Adding…" : `Add ${picked} item${picked === 1 ? "" : "s"}`}
              disabled={!!busy || !picked}
              onPress={() => void addPicked()}
            />
            <Btn
              label="Discard"
              variant="outline"
              disabled={!!busy}
              onPress={() => {
                setDrafts([]);
                setKeep([]);
              }}
            />
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    padding: 16,
    gap: 10,
  },
  section: { fontSize: 18, fontWeight: "800", color: colors.ink },
  muted: { color: colors.muted, fontSize: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderColor: colors.line },
  box: { width: 22, height: 22, borderWidth: 2, borderColor: colors.ink, borderRadius: 4, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.ink },
  tick: { color: colors.white, fontWeight: "900", fontSize: 13 },
  name: { fontWeight: "800", color: colors.ink },
  price: { fontWeight: "800", color: colors.ink },
});
