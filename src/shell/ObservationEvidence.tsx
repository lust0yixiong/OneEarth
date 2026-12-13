import { readCaseObservation } from "../domain/case-observations";
import { readLayerObservation } from "../domain/layer-observations";
import type { Message } from "../domain/types";
import { ArrowUpRight, ListChecks } from "lucide-react";
import type { ReactNode } from "react";
import { Result } from "./Result";

export function CaseObservationEvidence({
  value,
  origin,
}: {
  origin: string;
  value: Message["caseObservation"];
}) {
  const observation = readCaseObservation(value);
  if (!observation) return null;
  const utc = new Date(observation.observedAt).toISOString();
  const time = utc.replace("T", " ").replace(/(?:\.000)?Z$/u, " UTC");
  const usgs = observation.kind === "usgs-earthquake";
  const field = (name: string, value: number | null, unit = "") =>
    name + " " + (value === null ? "原记录未提供" : value + unit);
  const label = usgs ? "USGS" : "AWC METAR";
  return (
    <Result
      origin={origin}
      title={"原观测依据 · " + label + " · " + observation.id}
      icon={ListChecks}
      view={() => ({ kind: "EvidenceView" })}
      source={label}
      initial={false}
      preview={{
        prefix: "观测时间　",
        label: time,
        summary:
          label + " · " + observation.id + " · " + (usgs ? observation.place : observation.stationName),
      }}
      summary={[label, observation.id, time, observation.sourceUrl].join("\n")}
    >
      {(full) => (
        <section className="oe-evidence" data-case-observation={observation.id} data-observation-utc={utc}>
          {full && <p>原记录位置　{observation.point.join("°, ")}°</p>}
          <p>
            {usgs ? observation.place : observation.stationName} · <time dateTime={utc}>{time}</time>
          </p>
          <p>
            {usgs
              ? [field("震级", observation.magnitude), field("深度", observation.depthKm, " km")].join(" · ")
              : [
                  field("气温", observation.temperatureC, " °C"),
                  field("风速", observation.windKnots, " kt"),
                  observation.weather || "原记录未提供天气现象",
                ].join(" · ")}
          </p>
          <a href={observation.sourceUrl} target="_blank" rel="noreferrer">
            {usgs ? "USGS 事件页" : "AWC METAR 来源入口"} <ArrowUpRight size={12} aria-hidden="true" />
          </a>
        </section>
      )}
    </Result>
  );
}

export function LayerObservationEvidence({
  value,
  origin,
}: {
  origin: string;
  value: Message["layerObservation"];
}) {
  const observation = readLayerObservation(value);
  if (!observation) return null;
  const measurement = (value: number | null, unit: string) =>
    value === null ? "原记录缺测" : value + " " + unit;
  let title: string, identity: string, detail: ReactNode, reading: ReactNode;
  if (observation.kind === "imerg-cell") {
    title = "月降水";
    identity = observation.month;
    const product = observation.run === "Derived" ? "NASA POWER 派生" : "GPM IMERG " + observation.run;
    detail = (
      <>
        <time dateTime={identity}>{identity}</time> · 原生网格第 {observation.row} 行、第 {observation.column}{" "}
        列
      </>
    );
    reading = (
      <>
        {measurement(observation.value, observation.unit)} · {product} {observation.productVersion}
        {!observation.complete && (observation.through ? " · 截至 " + observation.through : " · 未覆盖整月")}
      </>
    );
  } else if (observation.kind === "ctd") {
    title = "CTD 剖面";
    identity = observation.stationId;
    detail = (
      <>
        {identity} · <time dateTime={observation.sampledAt}>{observation.sampledAt}</time> · 采样深度{" "}
        {observation.depthM} m
      </>
    );
    reading = (
      <>
        {observation.variable === "temperature" ? "水温" : "盐度"}{" "}
        {measurement(observation.value, observation.unit)}
      </>
    );
  } else {
    title = "冰川前缘";
    identity = observation.objectId;
    detail = (
      <>
        {observation.label} · <time dateTime={observation.observedOn}>{observation.observedOn}</time>
      </>
    );
  }
  return (
    <Result
      origin={origin}
      title={"原图层依据 · " + title}
      icon={ListChecks}
      view={() => ({ kind: "EvidenceView" })}
      source={observation.datasetId}
      initial={false}
      preview={{
        prefix: title + "　",
        label: identity,
        summary: observation.datasetId,
        content: <p>{reading || detail}</p>,
      }}
      summary={[title, identity, observation.datasetId, observation.sourceUrl].join("\n")}
    >
      {(full) => (
        <section
          className="oe-evidence"
          data-layer-observation={observation.kind}
          data-observation-id={identity}
        >
          {full && (
            <p>
              数据集　{observation.datasetId} · 版本校验值 <code>{observation.revision}</code>
            </p>
          )}
          <p>{detail}</p>
          {reading && <p>{reading}</p>}
          <a href={observation.sourceUrl} target="_blank" rel="noreferrer">
            查看原数据来源 <ArrowUpRight size={12} aria-hidden="true" />
          </a>
        </section>
      )}
    </Result>
  );
}
