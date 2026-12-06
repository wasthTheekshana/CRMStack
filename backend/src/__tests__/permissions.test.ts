import {
  ROLES,
  ATTACHMENT_CATEGORIES,
  isRole,
  seesAllRecords,
  canViewAttachment,
  canUploadAttachment,
  canViewAudit,
} from '../lib/permissions'

describe('permissions', () => {
  describe('isRole', () => {
    it('accepts the six AES roles', () => {
      for (const r of ['admin', 'sales', 'controller', 'approver', 'gm', 'om', 'legal']) {
        expect(isRole(r)).toBe(true)
      }
    })
    it('rejects unknown and non-string values', () => {
      expect(isRole('superadmin')).toBe(false)
      expect(isRole(undefined)).toBe(false)
      expect(isRole(null)).toBe(false)
      expect(isRole(42)).toBe(false)
    })
  })

  describe('seesAllRecords', () => {
    it('is true only for admin', () => {
      expect(seesAllRecords('admin')).toBe(true)
      for (const r of ['sales', 'controller', 'approver', 'gm', 'om', 'legal'] as const) {
        expect(seesAllRecords(r)).toBe(false)
      }
    })
  })

  describe('canViewAudit', () => {
    it('is true only for admin', () => {
      expect(canViewAudit('admin')).toBe(true)
      expect(canViewAudit('sales')).toBe(false)
      expect(canViewAudit('approver')).toBe(false)
    })
  })

  describe('attachment access', () => {
    it('hides costing sheets from OMs', () => {
      expect(canViewAttachment('om', 'costing')).toBe(false)
    })
    it('lets controllers view costing sheets', () => {
      expect(canViewAttachment('controller', 'costing')).toBe(true)
    })
    it('gives legal no attachment access in phase 1', () => {
      expect(canViewAttachment('legal', 'bdc')).toBe(false)
    })
    it('stops sales uploading costing sheets but lets controllers', () => {
      expect(canUploadAttachment('sales', 'costing')).toBe(false)
      expect(canUploadAttachment('controller', 'costing')).toBe(true)
    })
    it('never allows upload without view', () => {
      for (const role of ROLES) {
        for (const cat of ATTACHMENT_CATEGORIES) {
          if (canUploadAttachment(role, cat)) {
            expect(canViewAttachment(role, cat)).toBe(true)
          }
        }
      }
    })
  })
})
