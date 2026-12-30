import { strict as assert } from "node:assert";
import test from "node:test";
import type { HainaRecord } from "../src/domain/haina-record";
import { studyHaina } from "./study-haina";

function product(id:number,fields:Partial<HainaRecord> = {}):HainaRecord {
  return { id,name:"Surface temperature",description:"based on MOD11A1",provider:"sample",source:"catalogue",
    license:"public",access:"Public",version:"1",labels:[],card:{tags:[]},...fields };
}
const other = "10.1234/other";

test("primary DOI takes priority over the product codes and cited DOIs in a usage", () => {
  const match = studyHaina([
    product(4,{sourceIdentifier:"10.5281_zenodo.340"}),
    product(5,{sourceUrl:"https://doi.org/10.1234/abc"}),
    product(6,{sourceIdentifier:"EMAG2"}),
    product(7,{sourceUrl:"https://dataverse.harvard.edu/dataset.xhtml?persistentId=doi:10.7910/DVN/example"}),
  ]);
  assert.deepEqual(match("EMAG2 doi:10.1234/abc","doi:10.5281/ZENODO.340"),[4]);
  assert.deepEqual(match("https://doi.org/10.1234/abc.",other),[5]);
  assert.deepEqual(match("","10.7910/dvn/example"),[7]);
  assert.deepEqual(match("EMAG2",""),[]);
  assert.deepEqual(match("","10.5281/zenodo.3400"),[]);
});

test("encoded source identifiers preserve known nested paths, versions and DOI suffix underscores", () => {
  const match = studyHaina([
    product(1,{sourceIdentifier:"https__doi.org_10.5067_measures_srtm_srtmgl3.003"}),
    product(2,{sourceIdentifier:"10.5067_MEASURES_NASADEM_NASADEM_SIM.001"}),
    product(3,{sourceIdentifier:"10.1234_a_b"}),
  ]);
  assert.deepEqual(match("","10.5067/MEaSUREs/SRTM/SRTMGL3.003"),[1]);
  assert.deepEqual(match("","10.5067/MEaSUREs/SRTM/SRTMGL3.004"),[]);
  assert.deepEqual(match("","10.5067/MEASURES/NASADEM/NASADEM_SIM.001"),[2]);
  assert.deepEqual(match("","10.1234/a_b"),[3]);
  assert.deepEqual(match("","10.1234/a/b"),[]);
});

test("ambiguity, missing versions, restricted access and conflicting authority fail closed", () => {
  const match = studyHaina([
    product(1,{sourceIdentifier:other,access:"Limited"}),
    product(2,{sourceIdentifier:other,version:""}),
    product(3,{sourceIdentifier:other,version:"unknown"}),
    product(4,{sourceIdentifier:other,sourceUrl:"https://doi.org/10.1234/not-this"}),
    product(5,{sourceIdentifier:other}),product(5,{sourceIdentifier:other,version:"2"}),
    product(6,{sourceIdentifier:"EMAG2"}),product(7,{sourceIdentifier:"EMAG2"}),
  ]);
  assert.deepEqual(match("EMAG2 haina:1 haina:2 haina:3 haina:4 haina:5",other),[]);
});

test("only explicit products qualify and catalogue versions must agree when supplied", () => {
  const match = studyHaina([
    product(6,{name:"MODIS MYD13A1, MOD13A1, MYD11A1, MOD11A1, MCD43A4"}),
    product(7,{name:"MCD12Q1.061 MODIS Land Cover Type Yearly Global 500m"}),
    product(8,{name:"MERRA-2 tavg1_2d_slv_Nx: 2d,1-Hourly"}),
    product(9,{name:"Global Mosaic Map of 2006 based on MOD09A1"}),
  ]);
  assert.deepEqual(match("MOD13A1, MYD13A1 and MCD12Q1.061",other),[6,7]);
  assert.deepEqual(match("MCD12Q1.060 MYD13A1.061 MYD13A1.061X MOD09A1",other),[]);
  assert.deepEqual(match("Surface temperature Haina MERRA-2 xMOD11A1 MOD11A1_v2",other),[]);
  assert.deepEqual(match("https://example.com/MOD11A1 10.1234/MOD13A1",other),[]);
  assert.deepEqual(match("tavg1_2d_slv_Nx",other),[8]);
  assert.deepEqual(match("haina:8@2",other),[]);
  assert.deepEqual(match("haina:9@1 haina:7 haina:9@1",other),[7,9]);
});
