import { describe, expect, it } from 'vitest';

import {
  canDeleteAttachment,
  canDeleteDocument,
  canEdit,
  canManageSharing,
  canUploadAttachment,
  canView,
  isShareRole,
} from '@/lib/access';

describe('document access rules', () => {
  it('gives the owner full control', () => {
    expect(canView('owner')).toBe(true);
    expect(canEdit('owner')).toBe(true);
    expect(canManageSharing('owner')).toBe(true);
    expect(canDeleteDocument('owner')).toBe(true);
    expect(canUploadAttachment('owner')).toBe(true);
  });

  it('lets editors change content and upload files but not manage access or delete', () => {
    expect(canView('editor')).toBe(true);
    expect(canEdit('editor')).toBe(true);
    expect(canUploadAttachment('editor')).toBe(true);
    expect(canManageSharing('editor')).toBe(false);
    expect(canDeleteDocument('editor')).toBe(false);
  });

  it('keeps viewers read-only', () => {
    expect(canView('viewer')).toBe(true);
    expect(canEdit('viewer')).toBe(false);
    expect(canUploadAttachment('viewer')).toBe(false);
    expect(canManageSharing('viewer')).toBe(false);
    expect(canDeleteDocument('viewer')).toBe(false);
  });

  it('denies everything to people with no access', () => {
    expect(canView('none')).toBe(false);
    expect(canEdit('none')).toBe(false);
    expect(canUploadAttachment('none')).toBe(false);
    expect(canManageSharing('none')).toBe(false);
    expect(canDeleteDocument('none')).toBe(false);
  });

  it('only allows the owner or the uploader (if an editor) to remove an attachment', () => {
    expect(canDeleteAttachment('owner', 'usr_owner', 'usr_someone')).toBe(true);
    expect(canDeleteAttachment('editor', 'usr_editor', 'usr_editor')).toBe(true);
    expect(canDeleteAttachment('editor', 'usr_editor', 'usr_owner')).toBe(false);
    expect(canDeleteAttachment('viewer', 'usr_viewer', 'usr_viewer')).toBe(false);
    expect(canDeleteAttachment('none', 'usr_none', 'usr_none')).toBe(false);
  });

  it('accepts only editor and viewer share roles', () => {
    expect(isShareRole('editor')).toBe(true);
    expect(isShareRole('viewer')).toBe(true);
    expect(isShareRole('owner')).toBe(false);
    expect(isShareRole('admin')).toBe(false);
    expect(isShareRole(null)).toBe(false);
  });
});
