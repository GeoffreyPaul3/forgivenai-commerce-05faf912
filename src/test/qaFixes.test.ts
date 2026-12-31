import { describe, it, expect } from 'vitest';
import { ACADEMY_MODULES } from '@/pages/dashboard/agent/onboarding/steps/Phase3Training';
import { ASSESSMENT_QUESTIONS, scoreAssessment } from '@/pages/dashboard/agent/onboarding/steps/Phase4Assessment';
import { validateCustomerRegistration, splitFullName, extractProductColors } from '@/lib/qaHelpers';
import { PortfolioFinancialEngine } from '@/services/PortfolioFinancialEngine';

describe('QA Fixes — Academy, Customer Registration, Colour Variants & Ownership Math', () => {
  it('provides real lesson content and knowledge check for every Academy module', () => {
    expect(ACADEMY_MODULES.length).toBe(7);
    for (const mod of ACADEMY_MODULES) {
      expect(mod.summary.length).toBeGreaterThan(20);
      expect(mod.keyPoints.length).toBeGreaterThanOrEqual(3);
      expect(mod.checkQuestion.options.length).toBeGreaterThanOrEqual(3);
      expect(mod.checkQuestion.correctIdx).toBeGreaterThanOrEqual(0);
      expect(mod.checkQuestion.correctIdx).toBeLessThan(mod.checkQuestion.options.length);
    }
  });

  it('scores the 8-question Final Assessment fairly around the 70% threshold', () => {
    expect(ASSESSMENT_QUESTIONS.length).toBe(8);

    const allCorrect = Object.fromEntries(ASSESSMENT_QUESTIONS.map((q) => [q.id, q.correctIdx]));
    expect(scoreAssessment(allCorrect)).toEqual({ correct: 8, total: 8, score: 100, passed: true });

    const sixCorrect = { ...allCorrect };
    sixCorrect.q1 = (ASSESSMENT_QUESTIONS[0].correctIdx + 1) % 4;
    sixCorrect.q2 = (ASSESSMENT_QUESTIONS[1].correctIdx + 1) % 4;
    expect(scoreAssessment(sixCorrect)).toEqual({ correct: 6, total: 8, score: 75, passed: true });

    const fiveCorrect = { ...sixCorrect };
    fiveCorrect.q3 = (ASSESSMENT_QUESTIONS[2].correctIdx + 1) % 4;
    expect(scoreAssessment(fiveCorrect)).toEqual({ correct: 5, total: 8, score: 63, passed: false });
  });

  it('validates customer registration inputs and splits full names safely for ERP sync', () => {
    expect(validateCustomerRegistration({ first_name: '  ', phone: '+265991234567' }).valid).toBe(false);
    expect(validateCustomerRegistration({ first_name: 'Mary', phone: '123' }).valid).toBe(false);
    expect(validateCustomerRegistration({ first_name: 'Mary', phone: '+265991234567', email: 'bad-email' }).valid).toBe(false);

    const ok = validateCustomerRegistration({
      first_name: 'Mary',
      last_name: 'Banda',
      phone: '+265991234567',
      email: 'mary@example.com',
      location: 'Lilongwe',
    });
    expect(ok.valid).toBe(true);
    expect(ok.payload?.first_name).toBe('Mary');
    expect(ok.payload?.last_name).toBe('Banda');
    expect(ok.payload?.name).toBe('Mary Banda');

    expect(splitFullName('Geoffrey Phiri')).toEqual({ first_name: 'Geoffrey', last_name: 'Phiri' });
    expect(splitFullName('Tendai')).toEqual({ first_name: 'Tendai', last_name: '' });
  });

  it('extracts deduplicated colours from both product.colors and product.variants', () => {
    const colors = extractProductColors({
      colors: ['Black, Red'],
      variants: [
        { color: 'red' },
        { color: 'Navy Blue' },
        { colour: 'Emerald / Gold' },
      ],
    });
    expect(colors).toEqual(['Black', 'Red', 'Navy Blue', 'Emerald', 'Gold']);
  });

  it('splits owned vs marketplace acquisition cost and reconciles product/vendor snapshots on V3.0 orders', () => {
    const engine = new PortfolioFinancialEngine(
      [
        {
          id: 'ord-mix',
          total: 60000,
          status: 'paid',
          created_at: '2026-12-15T10:00:00Z',
          items: [
            { product_id: 'own-1', name: 'Owned Dress', price: 20000, quantity: 1, vendor_cost: 10000, rights_type: 'fsc_owned' },
            { product_id: 'mkt-1', name: 'Vendor Shoe', price: 40000, quantity: 1, vendor_cost: 20000, vendor_id: 'v1', rights_type: 'shared' },
          ],
          total_vendor_cost: 30000,
          cac_total: 4500,
          packaging_total: 2000,
          logistics_total: 0,
          payment_provision_total: 1800,
          vat_equivalent_total: 8936.17,
          output_vat_liability: 0,
          additional_ordinary_revenue: 8936.17,
          net_fsc_contribution: 9000,
          agent_commission_total: 2400,
          loyalty_discount_total: 0,
        },
      ],
      [
        { id: 'own-1', name: 'Owned Dress', vendor_cost: 10000, landed_cost: 10000, price: 20000, vendor_id: null, rights_type: 'fsc_owned', stock_quantity: 5 },
        { id: 'mkt-1', name: 'Vendor Shoe', vendor_cost: 20000, price: 40000, vendor_id: 'v1', rights_type: 'shared', stock_quantity: 5 },
      ],
      [{ id: 'v1', name: 'Vendor One', sla_score: 90 }],
      {
        commission_rate: 8,
        cac_rate: 15,
        fsc_markup_rate: 15,
        gateway_rate: 3,
        marketing_rate: 15,
        platform_rate: 0,
        reserve_rate: 0,
        tax_rate: 17.5,
        vat_pricing_rate: 17.5,
        vat_registered: false,
        vat_turnover_threshold: 50000000,
        packaging_cost: 1000,
        delivery_cost: 0,
        operations_cost: 0,
      }
    );

    const costs = engine.getCosts();
    expect(costs.ownedAcquisitionCost).toBeCloseTo(10000, 2);
    expect(costs.marketplaceVendorCost).toBeCloseTo(20000, 2);
    expect(costs.vendorCost).toBeCloseTo(30000, 2);

    const prods = engine.getProductAnalytics();
    const ownedProd = prods.find((p) => p.id === 'own-1')!;
    const mktProd = prods.find((p) => p.id === 'mkt-1')!;
    expect(ownedProd.ownershipType).toBe('owned');
    expect(ownedProd.markupGenerated).toBeCloseTo(3000, 2);
    expect(mktProd.ownershipType).toBe('marketplace');
    expect(mktProd.markupGenerated).toBeCloseTo(6000, 2);

    const vendors = engine.getVendorAnalytics();
    const v1 = vendors.find((v) => v.id === 'v1')!;
    expect(v1.vendorCost).toBeCloseTo(20000, 2);
    expect(v1.markupGenerated).toBeCloseTo(6000, 2);
    expect(v1.commissionPaid).toBeCloseTo(1600, 2);
  });
});
