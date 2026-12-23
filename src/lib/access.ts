import type { AccessLevel, ShareRole } from './types';

export function isShareRole(value: unknown): value is ShareRole {
  return value === 'editor' || value === 'viewer';
}

export function canView(access: AccessLevel): boolean {
  return access === 'owner' || access === 'editor' || access === 'viewer';
}

export function canEdit(access: AccessLevel): boolean {
  return access === 'owner' || access === 'editor';
}

export function canManageSharing(access: AccessLevel): boolean {
  return access === 'owner';
}

export function canDeleteDocument(access: AccessLevel): boolean {
  return access === 'owner';
}

export function canUploadAttachment(access: AccessLevel): boolean {
  return access === 'owner' || access === 'editor';
}

export function canDeleteAttachment(
  access: AccessLevel,
  userId: string,
  uploadedById: string,
): boolean {
  return access === 'owner' || (access === 'editor' && userId === uploadedById);
}

export function accessLabel(access: AccessLevel): string {
  switch (access) {
    case 'owner':
      return 'Owner';
    case 'editor':
      return 'Can edit';
    case 'viewer':
      return 'Can view';
    default:
      return 'No access';
  }
}
