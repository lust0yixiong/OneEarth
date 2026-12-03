export const observationRestrictedMessage="当前无法核对这份答复的原观测资料读取权限。已隐藏受保护的答复和来源。";
export const observationRestrictedQuestion="涉及受保护观测资料的研究问题";
export type ObservationDeliveryView="authorized"|"restricted";
export function restrictedObservationResponse(){
 return {message:observationRestrictedMessage,observationView:"restricted" as const};
}
