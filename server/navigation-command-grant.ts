import {navigationTarget} from "./place-lookup";
import {flightCatalogueIntent} from "../src/domain/flight-catalogue";

/** The legacy grammar is an authorization shortcut only for the exact current
 * explicit command. The executor still decides whether to use the capability. */
export function explicitMapNavigation(query:string){
 const flight=flightCatalogueIntent(query);
 if(flight)return {place:flight.place,arrivalCatalogue:{present:flight.present}};
 const direct=navigationTarget(query);
 return direct?{place:direct.place}:undefined;
}
