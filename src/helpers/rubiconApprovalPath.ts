export const RUBICON_APPROVAL_SERVICE = 'u-approval';
export const RUBICON_APPROVAL_LIST_PATH = '/u-approval/instances';

export const buildRubiconApprovalLink = (entityCode: string, entityId: string | number) => `/${RUBICON_APPROVAL_SERVICE}/${entityCode}-${entityId}`;
