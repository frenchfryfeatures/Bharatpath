"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import { useGetEmployerKybQuery } from "@/store/employer/kyb";
import { INDIAN_STATES } from "@/features/student/onboarding/constants";
import type { Posting } from "@/features/jobs/posting";
import { Field, TextInput, CheckboxRow, SelectInput } from "./job-form-fields";
import type { JobWorkMode } from "../../types";

type Point = [number, number];
type Place = {
  geometry: { coordinates: Point };
  properties: Record<string, string>;
};
const locationApi =
  process.env.NEXT_PUBLIC_PHOTON_URL || "https://photon.komoot.io";
const action =
  "rounded-lg border border-[#c7d6ed] bg-white px-3 py-2 text-sm font-semibold text-[#28578f] hover:bg-blue-50 disabled:opacity-50";

function PinMap({ point, move }: { point: Point; move: (p: Point) => void }) {
  const node = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const onMove = useRef(move);
  const [lat, lon] = point;
  useEffect(() => {
    onMove.current = move;
  }, [move]);
  useEffect(() => {
    let alive = true;
    const target = node.current;
    if (!target) return;
    void import("leaflet").then((L) => {
      if (!alive) return;
      const m = L.map(target, { scrollWheelZoom: false }).setView(
        [lat, lon],
        16,
      );
      map.current = m;
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
      }).addTo(m);
      const pin = L.marker([lat, lon], {
        draggable: true,
        icon: L.divIcon({
          className: "",
          html: '<div style="width:22px;height:22px;border-radius:50%;border:4px solid white;background:#224fa4;box-shadow:0 1px 6px #333"></div>',
          iconSize: [22, 22],
        }),
      }).addTo(m);
      marker.current = pin;
      pin.on("dragend", () => {
        const p = pin.getLatLng();
        onMove.current([p.lat, p.lng]);
      });
      m.on("click", (e) => onMove.current([e.latlng.lat, e.latlng.lng]));
    });
    return () => {
      alive = false;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, [lat, lon]);
  return (
    <div
      ref={node}
      className="relative z-0 h-56 w-full rounded-xl"
      aria-label="Office map. Click or drag to move the pin."
    />
  );
}
export function WorkLocation({
  p,
  patch,
  mode,
  city,
  setCity,
  disabled,
}: {
  p: Posting;
  patch: (v: Partial<Posting>) => void;
  mode: JobWorkMode | "";
  city: string;
  setCity: (s: string) => void;
  disabled: boolean;
}) {
  const owner = useSessionIdentity().user?.backendRole === "EMPLOYER_OWNER";
  const { data } = useGetEmployerKybQuery(undefined, { skip: !owner });
  const answers = (data?.answers ?? {}) as Record<string, string>;
  const [message, msg] = useState("");
  const [places, show] = useState<Place[]>([]);
  const [pending, setPending] = useState<Point | null>(null);
  const [suggestion, suggest] = useState<Place | null>(null);
  const request = useRef(0);
  const clear = { latitude: null, longitude: null };
  const reset = () => {
    request.current++;
    show([]);
    setPending(null);
    suggest(null);
    msg("");
  };
  function applyAddress(a: Partial<Posting>, name: string) {
    reset();
    patch({ ...clear, ...a });
    if (name) setCity(name);
  }
  function label(item: Place) {
    const a = item.properties;
    return [
      ...new Set(
        [
          a.name,
          a.housenumber,
          a.street,
          a.district,
          a.city,
          a.state,
          a.postcode,
        ].filter(Boolean),
      ),
    ].join(", ");
  }
  async function lookup(point?: Point) {
    const id = ++request.current;
    show([]);
    suggest(null);
    setPending(point ?? null);
    msg("Looking up the address…");
    try {
      const url = point
        ? "/reverse?lat=" + point[0] + "&lon=" + point[1]
        : "/api/?limit=5&q=" +
          encodeURIComponent(
            [p.address, city, "India"].filter(Boolean).join(", "),
          );
      const r = await fetch(locationApi + url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw Error();
      const result = (await r.json()).features as Place[];
      if (request.current !== id) return;
      if (!result.length) throw Error();
      if (point) suggest(result[0]);
      else show(result);
      msg(
        point
          ? "Check the pin and confirm the address."
          : "Choose an address to place the pin.",
      );
    } catch {
      if (id === request.current)
        msg(
          "Address lookup unavailable. Enter the address manually or confirm a pin.",
        );
    }
  }
  function locate() {
    reset();
    const id = request.current;
    if (!navigator.geolocation) {
      msg("Location unavailable. Enter an address manually.");
      return;
    }
    msg("Waiting for location permission…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request.current === id)
          void lookup([coords.latitude, coords.longitude]);
      },
      () => {
        if (request.current === id)
          msg("Location unavailable. Enter your address or search manually.");
      },
      { timeout: 12000, enableHighAccuracy: true },
    );
  }
  function confirmPoint() {
    if (!pending) return;
    const a = suggestion?.properties;
    applyAddress(
      {
        latitude: pending[0],
        longitude: pending[1],
        ...(a && suggestion
          ? {
              address: label(suggestion),
              state: a.state ?? "",
              locality: a.district || a.locality || "",
              pin: /^[1-9][0-9]{5}$/.test(a.postcode) ? a.postcode : "",
            }
          : {}),
      },
      a?.city || a?.county || city,
    );
  }
  const current: Point | null =
    pending ??
    (p.latitude != null && p.longitude != null
      ? [p.latitude, p.longitude]
      : null);
  if (mode === "REMOTE")
    return (
      <Field label="Eligible regions" wide>
        <TextInput
          value={p.territory}
          onChange={(territory) => patch({ territory })}
          placeholder="Anywhere in India or specific states"
        />
      </Field>
    );
  return (
    <fieldset
      disabled={disabled}
      className="col-span-full grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2"
    >
      <div className="col-span-full flex flex-wrap gap-2">
        {answers.address_line1 && (
          <button
            type="button"
            className={action}
            onClick={() =>
              applyAddress(
                {
                  address: [answers.address_line1, answers.address_line2]
                    .filter(Boolean)
                    .join(", "),
                  state:
                    INDIAN_STATES.find((s) => s.code === answers.state)?.name ||
                    answers.state ||
                    "",
                  pin: answers.pincode || "",
                  locality: "",
                  unit: "",
                  landmark: "",
                },
                answers.city,
              )
            }
          >
            Use registered office
          </button>
        )}
        <button type="button" className={action} onClick={locate}>
          ◎ Detect current location
        </button>
        <p className="w-full text-xs text-slate-600">
          Location is optional. Search and detection share your query or pin
          with the map provider. Confirm before saving.
        </p>
      </div>
      <Field
        label={mode === "FIELD" ? "Reporting address" : "Office address"}
        wide
      >
        <div className="flex gap-2">
          <div className="flex-1">
            <TextInput
              value={p.address}
              onChange={(address) => {
                reset();
                patch({ address, ...clear });
              }}
              placeholder="Street, building or landmark"
            />
          </div>
          <button
            type="button"
            disabled={!p.address && !city}
            onClick={() => lookup()}
            className={action}
          >
            Search map
          </button>
        </div>
      </Field>
      {message && (
        <p role="status" className="col-span-full text-sm text-blue-900">
          {message}
        </p>
      )}
      {places.map((item, i) => (
        <button
          type="button"
          className={action + " col-span-full text-left"}
          key={i}
          onClick={() => {
            setPending([
              item.geometry.coordinates[1],
              item.geometry.coordinates[0],
            ]);
            suggest(item);
            show([]);
            msg("Check the pin before confirming.");
          }}
        >
          {label(item)}
        </button>
      ))}
      {current && (
        <div className="col-span-full space-y-2 text-sm">
          {disabled ? (
            <p>Saved office pin</p>
          ) : (
            <PinMap point={current} move={(v) => void lookup(v)} />
          )}
          <p>
            {suggestion
              ? label(suggestion)
              : current.map((n) => n.toFixed(5)).join(", ")}{" "}
            · {pending ? "Unconfirmed" : "Saved position"}
          </p>
          {pending ? (
            <>
              <button type="button" className={action} onClick={confirmPoint}>
                Confirm location
              </button>{" "}
              <button type="button" className={action} onClick={reset}>
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              className={action}
              onClick={() => patch(clear)}
            >
              Remove pin
            </button>
          )}
        </div>
      )}
      {(["unit", "locality", "landmark", "state", "pin"] as const).map(
        (key, i) => (
          <Field
            key={key}
            label={
              [
                "Floor / plot / shop",
                "Locality",
                "Landmark",
                "State",
                "PIN code",
              ][i]
            }
          >
            <TextInput value={p[key]} onChange={(v) => patch({ [key]: v })} />
          </Field>
        ),
      )}
      {mode === "HYBRID" && (
        <Field label="Office days per week" required>
          <input
            className="w-full rounded-lg border border-[#dfe2e8] p-3"
            type="number"
            min={1}
            max={7}
            value={p.office_days ?? ""}
            onChange={(e) =>
              patch({ office_days: Number(e.target.value) || null })
            }
          />
        </Field>
      )}
      {mode === "FIELD" && (
        <Field label="Service territory" required>
          <TextInput
            value={p.territory}
            onChange={(territory) => patch({ territory })}
          />
        </Field>
      )}
      <Field
        label="Preferred hiring radius"
        hint="Used for matching only with a confirmed pin and candidate commute area."
      >
        <SelectInput
          ariaLabel="Preferred hiring radius"
          value={String(p.radius_km ?? "all")}
          options={["all", "5", "10", "20", "50"].map((v) => ({
            value: v,
            label: v === "all" ? "Unrestricted" : v + " km",
          }))}
          onChange={(v) =>
            patch({
              radius_km:
                v === "all" ? null : (Number(v) as Posting["radius_km"]),
            })
          }
        />
      </Field>
      <Field label="Accept relocating applicants?">
        <SelectInput
          ariaLabel="Accept relocating applicants"
          value={
            p.accepts_relocation === null ? "any" : String(p.accepts_relocation)
          }
          options={[
            { value: "any", label: "No preference" },
            { value: "true", label: "Yes, from across India" },
            { value: "false", label: "Prefer local applicants" },
          ]}
          onChange={(v) =>
            patch({ accepts_relocation: v === "any" ? null : v === "true" })
          }
        />
      </Field>
      <div className="col-span-full">
        <CheckboxRow
          label="Show full address publicly"
          hint="Otherwise candidates see city and locality until shortlisted. Walk-in venues are public."
          checked={p.address_public}
          onChange={(v) => patch({ address_public: v })}
        />
      </div>
    </fieldset>
  );
}
