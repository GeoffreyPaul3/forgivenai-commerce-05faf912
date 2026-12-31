export interface OrderItem {
  product_id?: string;
  name?: string;
  price: number;
  quantity: number;
  vendor_id?: string;
  vendor_cost?: number;
  rights_type?: 'shared' | 'exclusive' | 'fsc_owned';
  tax_classification?: 'standard' | 'zero_rated' | 'exempt';
}

export interface Order {
  id: string;
  total: number;
  status: string;
  created_at: string;
  items: OrderItem[];
  customer_id?: string | null;
  customer_phone?: string | null;
  agent_id?: string | null;
  attributed_agent_id?: string | null;
  agent_commission_total?: number | null;
  total_vendor_cost?: number | null;
  fsc_markup_total?: number | null;
  cac_total?: number | null;
  packaging_total?: number | null;
  logistics_total?: number | null;
  payment_provision_total?: number | null;
  vat_equivalent_total?: number | null;
  output_vat_liability?: number | null;
  additional_ordinary_revenue?: number | null;
  net_fsc_contribution?: number | null;
  loyalty_discount_total?: number | null;
  actual_packaging_cost?: number | null;
  actual_gateway_fee?: number | null;
  is_demo?: boolean | null;
}

export interface Product {
  id: string;
  name: string;
  vendor_cost: number;
  landed_cost?: number | null;
  price: number;
  vendor_id?: string | null;
  rights_type?: 'shared' | 'exclusive' | 'fsc_owned' | null;
  tax_classification?: 'standard' | 'zero_rated' | 'exempt' | null;
  stock_quantity?: number | null;
  category?: string | null;
}

export interface Vendor {
  id: string;
  name: string;
  sla_score?: number | null;
}

export interface PricingPolicy {
  policy_version?: string;
  commission_rate: number;
  cac_rate?: number;
  fsc_markup_rate?: number;
  gateway_rate: number;
  marketing_rate: number;
  platform_rate: number;
  reserve_rate: number;
  tax_rate: number;
  vat_pricing_rate?: number;
  vat_registered?: boolean;
  vat_turnover_threshold?: number;
  packaging_cost: number;
  delivery_cost: number;
  operations_cost: number;
  target_margin?: number;
  ordinary_allocation_rate?: number;
  liquidity_allocation_rate?: number;
  emergency_reserve_share?: number;
  working_capital_share?: number;
  debt_protection_share?: number;
  surplus_infra_share?: number;
  surplus_reinvest_share?: number;
  surplus_owner_share?: number;
  surplus_bonus_share?: number;
  owner_payout_active?: boolean;
  bonus_payout_active?: boolean;
  monthly_ordinary_obligations?: number;
  monthly_contribution_target?: number;
  selling_days_per_month?: number;
  cash_cow_min_units?: number;
}

export interface V3ContributionDistribution {
  // Stage 1: Primary allocation of positive FSC contribution (80 / 20 -> 12 / 5 / 3)
  ordinaryOperations: number;
  protectedLiquidity: number;
  emergencyReserve: number;
  workingCapitalProtection: number;
  debtProtection: number;
  // Stage 2: Eligible surplus distribution (35 / 35 / 20 / 10)
  eligibleSurplus: number;
  infrastructure: number;
  reinvestment: number;
  ownership: number;
  employeeBonus: number;
  ownershipActive: boolean;
  bonusActive: boolean;
  // Backward-compatible UI aliases
  operations: number;
  ownerDrawings: number;
  reserve: number;
}

export interface Document3Costs {
  vendorCost: number;
  ownedAcquisitionCost: number;
  marketplaceVendorCost: number;
  cacPool: number;
  remainingCacPool: number;
  loyaltyConcessions: number;
  packaging: number;
  actualPackagingCost: number;
  logistics: number;
  gateway: number;
  actualGatewayFee: number;
  platform: number;
  tax: number; // Output VAT liability when VAT-registered
  vatEquivalentTotal: number;
  additionalOrdinaryRevenue: number; // VAT-equivalent while lawfully unregistered
  totalDeductions: number;
  fscMarkup: number;
  agentCommissionPaid: number;
  distribution: V3ContributionDistribution;
}

export interface ProductIntelligence {
  id: string;
  name: string;
  category: string;
  ownershipType: 'owned' | 'marketplace';
  revenue: number;
  unitsSold: number;
  vendorCost: number;
  markupGenerated: number;
  mcp: number;
  ppi: number;
  /** Owned capital ROI for owned inventory; marketplace contribution ratio for vendor items. */
  roi: number;
  metricLabel: 'Owned Capital ROI' | 'Marketplace Contribution Ratio';
  classification: string;
}

export interface VendorIntelligence {
  id: string;
  name: string;
  revenue: number;
  vendorCost: number;
  markupGenerated: number;
  commissionPaid: number;
  mcp: number;
  ppi: number;
  contributionRatio: number;
  roi: number;
  healthScore: number;
}

export interface CustomerCohortIntelligence {
  totalCustomers: number;
  repeatCustomers: number;
  repeatPurchaseRatePct: number;
  retentionRatePct: number;
  averageOrderValue: number;
  averageItemsPerOrder: number;
  cacGenerated: number;
  cacConsumedByBenefits: number;
  remainingCacAvailable: number;
  acquisitionPaybackMultiple: number;
}

const COMPLETED_STATUSES = new Set(['paid', 'confirmed', 'processing', 'shipped', 'delivered']);

export class PortfolioFinancialEngine {
  private orders: Order[];
  private products: Record<string, Product>;
  private vendors: Record<string, Vendor>;
  private policy: PricingPolicy;

  private monthlyContributionTarget: number;
  private monthlyOrdinaryObligations: number;
  private sellingDaysPerMonth: number;
  private cashCowMinUnits: number;

  private aggregatedRevenue = 0;
  private aggregatedItemsSold = 0;
  private ownedInventoryCostAtStock = 0;

  private costs: Document3Costs;
  private productMetrics: Record<string, ProductIntelligence> = {};
  private vendorMetrics: Record<string, VendorIntelligence> = {};
  private customerStats: Record<string, { orderCount: number; totalSpend: number; contribution: number; cacGen: number; cacUsed: number }> = {};

  constructor(
    orders: Order[],
    products: Product[],
    vendors: Vendor[],
    policy: PricingPolicy
  ) {
    // Exclude demo orders & non-qualifying statuses
    this.orders = (orders || []).filter((o) => !o.is_demo && COMPLETED_STATUSES.has(o.status));
    this.policy = {
      policy_version: '3.0',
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
      vat_turnover_threshold: 50_000_000,
      packaging_cost: 1000,
      delivery_cost: 0,
      operations_cost: 0,
      ordinary_allocation_rate: 80,
      liquidity_allocation_rate: 20,
      emergency_reserve_share: 60,
      working_capital_share: 25,
      debt_protection_share: 15,
      surplus_infra_share: 35,
      surplus_reinvest_share: 35,
      surplus_owner_share: 20,
      surplus_bonus_share: 10,
      owner_payout_active: false,
      bonus_payout_active: false,
      monthly_ordinary_obligations: 0,
      monthly_contribution_target: 0,
      selling_days_per_month: 22,
      cash_cow_min_units: 5,
      ...policy,
    };

    const ordRate = (this.policy.ordinary_allocation_rate ?? 80) / 100;
    this.monthlyOrdinaryObligations = Math.max(0, Number(this.policy.monthly_ordinary_obligations || 0));
    const configuredTarget = Number(this.policy.monthly_contribution_target || 0);
    // V3.0 Section 9: required minimum contribution = monthly ordinary obligations / ordinary allocation rate
    this.monthlyContributionTarget = configuredTarget > 0
      ? configuredTarget
      : (this.monthlyOrdinaryObligations > 0 && ordRate > 0 ? this.monthlyOrdinaryObligations / ordRate : 0);
    this.sellingDaysPerMonth = Math.max(1, Number(this.policy.selling_days_per_month || 22));
    this.cashCowMinUnits = Math.max(1, Number(this.policy.cash_cow_min_units || 5));

    this.products = (products || []).reduce((acc, p) => {
      if (p.rights_type === 'fsc_owned' && (p.stock_quantity || 0) > 0) {
        const unitCost = Number(p.landed_cost || p.vendor_cost || 0);
        this.ownedInventoryCostAtStock += unitCost * Number(p.stock_quantity || 0);
      }
      return { ...acc, [p.id]: p };
    }, {} as Record<string, Product>);

    this.vendors = (vendors || []).reduce((acc, v) => ({ ...acc, [v.id]: v }), {});

    this.costs = {
      vendorCost: 0,
      ownedAcquisitionCost: 0,
      marketplaceVendorCost: 0,
      cacPool: 0,
      remainingCacPool: 0,
      loyaltyConcessions: 0,
      packaging: 0,
      actualPackagingCost: 0,
      logistics: 0,
      gateway: 0,
      actualGatewayFee: 0,
      platform: 0,
      tax: 0,
      vatEquivalentTotal: 0,
      additionalOrdinaryRevenue: 0,
      totalDeductions: 0,
      fscMarkup: 0,
      agentCommissionPaid: 0,
      distribution: {
        ordinaryOperations: 0,
        protectedLiquidity: 0,
        emergencyReserve: 0,
        workingCapitalProtection: 0,
        debtProtection: 0,
        eligibleSurplus: 0,
        infrastructure: 0,
        reinvestment: 0,
        ownership: 0,
        employeeBonus: 0,
        ownershipActive: !!this.policy.owner_payout_active,
        bonusActive: !!this.policy.bonus_payout_active,
        operations: 0,
        ownerDrawings: 0,
        reserve: 0,
      },
    };

    this.processPortfolio();
  }

  private processPortfolio() {
    const cacRatePct = this.policy.cac_rate ?? this.policy.marketing_rate ?? 15;
    const gatewayRatePct = this.policy.gateway_rate ?? 3;
    const vatPricingPct = this.policy.vat_pricing_rate ?? this.policy.tax_rate ?? 17.5;
    const isVatRegistered = !!this.policy.vat_registered;
    const packagingUnit = this.policy.packaging_cost ?? 1000;
    const deliveryUnit = this.policy.delivery_cost ?? 0;

    this.orders.forEach((order) => {
      const orderTotal = Number(order.total || 0);
      this.aggregatedRevenue += orderTotal;

      const items = Array.isArray(order.items) ? order.items : [];
      const orderHasSnapshot =
        order.total_vendor_cost != null &&
        order.net_fsc_contribution != null &&
        order.payment_provision_total != null;

      let orderContribution = 0;
      let orderCacGen = 0;
      let orderCacUsed = 0;
      let orderItemCostTotal = 0;
      let orderOwnedCostShare = 0;
      const itemCount = items.reduce((s, it) => s + Number(it.quantity || 1), 0) || 1;
      const itemEntries: Array<{
        productId: string;
        vendorId: string;
        isOwned: boolean;
        quantity: number;
        itemRevenue: number;
        totalAcquisitionCost: number;
        fscMarkup: number;
        commission: number;
      }> = [];

      items.forEach((item: OrderItem) => {
        const productId = item.product_id || item.name || 'Unknown';
        const prod = item.product_id ? this.products[item.product_id] : undefined;
        const quantity = Math.max(1, Number(item.quantity || 1));
        const itemRevenue = Number(item.price || 0) * quantity;

        this.aggregatedItemsSold += quantity;

        const rightsType = item.rights_type || prod?.rights_type || ((!item.vendor_id && !prod?.vendor_id && prod) ? 'fsc_owned' : 'shared');
        const isOwned = rightsType === 'fsc_owned';
        let baseCost = Number(item.vendor_cost || 0);
        if (!baseCost && prod) {
          baseCost = isOwned ? Number(prod.landed_cost || prod.vendor_cost || 0) : Number(prod.vendor_cost || 0);
        }
        const totalAcquisitionCost = baseCost * quantity;
        orderItemCostTotal += totalAcquisitionCost;
        if (isOwned) orderOwnedCostShare += totalAcquisitionCost;

        const taxClass = item.tax_classification || prod?.tax_classification || 'standard';
        const V = taxClass === 'zero_rated' || taxClass === 'exempt' ? 0 : vatPricingPct / 100;
        const G = gatewayRatePct / 100;

        const paymentProvision = itemRevenue * G;
        const vatEquivalent = V > 0 ? (itemRevenue * V) / (1 + V) : 0;
        const outputVat = isVatRegistered ? vatEquivalent : 0;
        const addOrdRev = !isVatRegistered ? vatEquivalent : 0;

        const packaging = packagingUnit * quantity;
        const logistics = deliveryUnit * quantity;
        const cacAllocation = (totalAcquisitionCost * cacRatePct) / 100;

        const totalDeductions =
          totalAcquisitionCost +
          cacAllocation +
          packaging +
          logistics +
          paymentProvision +
          vatEquivalent;

        const fscMarkup = itemRevenue - totalDeductions;
        const hasAgent = !!(order.attributed_agent_id || order.agent_id);
        const commission = hasAgent
          ? (order.agent_commission_total != null
              ? Number(order.agent_commission_total) * (quantity / itemCount)
              : (totalAcquisitionCost * (this.policy.commission_rate ?? 8)) / 100)
          : 0;
        const loyalty = order.loyalty_discount_total != null
          ? Number(order.loyalty_discount_total) * (quantity / itemCount)
          : 0;

        if (!orderHasSnapshot) {
          this.costs.vendorCost += totalAcquisitionCost;
          if (isOwned) this.costs.ownedAcquisitionCost += totalAcquisitionCost;
          else this.costs.marketplaceVendorCost += totalAcquisitionCost;

          this.costs.cacPool += cacAllocation;
          this.costs.agentCommissionPaid += commission;
          this.costs.loyaltyConcessions += loyalty;
          this.costs.packaging += packaging;
          this.costs.logistics += logistics;
          this.costs.gateway += paymentProvision;
          this.costs.vatEquivalentTotal += vatEquivalent;
          this.costs.tax += outputVat;
          this.costs.additionalOrdinaryRevenue += addOrdRev;
          this.costs.totalDeductions += totalDeductions;
          this.costs.fscMarkup += fscMarkup;
        }

        orderContribution += fscMarkup;
        orderCacGen += cacAllocation;
        orderCacUsed += commission + loyalty;

        // Product Analytics
        if (!this.productMetrics[productId]) {
          this.productMetrics[productId] = {
            id: productId,
            name: item.name || prod?.name || 'Unknown',
            category: prod?.category || 'Uncategorized',
            ownershipType: isOwned ? 'owned' : 'marketplace',
            revenue: 0,
            unitsSold: 0,
            vendorCost: 0,
            markupGenerated: 0,
            mcp: 0,
            ppi: 0,
            roi: 0,
            metricLabel: isOwned ? 'Owned Capital ROI' : 'Marketplace Contribution Ratio',
            classification: '',
          };
        }
        const pm = this.productMetrics[productId];
        pm.revenue += itemRevenue;
        pm.unitsSold += quantity;
        if (!orderHasSnapshot) {
          pm.vendorCost += totalAcquisitionCost;
          pm.markupGenerated += fscMarkup;
        }

        // Vendor Analytics (exclude owned inventory from marketplace vendor payable scoring)
        const vendorId = isOwned ? 'In-House' : (item.vendor_id || prod?.vendor_id || 'In-House');
        if (!this.vendorMetrics[vendorId]) {
          this.vendorMetrics[vendorId] = {
            id: vendorId,
            name: this.vendors[vendorId]?.name || (vendorId === 'In-House' ? 'FSC Owned Inventory' : vendorId),
            revenue: 0,
            vendorCost: 0,
            markupGenerated: 0,
            commissionPaid: 0,
            mcp: 0,
            ppi: 0,
            contributionRatio: 0,
            roi: 0,
            healthScore: 100,
          };
        }
        const vm = this.vendorMetrics[vendorId];
        vm.revenue += itemRevenue;
        if (!orderHasSnapshot) {
          vm.vendorCost += totalAcquisitionCost;
          vm.markupGenerated += fscMarkup;
          vm.commissionPaid += commission;
        }

        itemEntries.push({
          productId,
          vendorId,
          isOwned,
          quantity,
          itemRevenue,
          totalAcquisitionCost,
          fscMarkup,
          commission,
        });
      });

      // If order already carries authoritative V3.0 snapshot totals, prefer them at portfolio level
      // AND reconcile owned vs marketplace acquisition cost + per-product/per-vendor shares.
      if (orderHasSnapshot) {
        const acq = Number(order.total_vendor_cost || 0);
        const cac = Number(order.cac_total || 0);
        const comm = Number(order.agent_commission_total || 0);
        const loy = Number(order.loyalty_discount_total || 0);
        const pkg = Number(order.packaging_total || 0);
        const log = Number(order.logistics_total || 0);
        const pay = Number(order.payment_provision_total || 0);
        const vatEq = Number(order.vat_equivalent_total || 0);
        const outVat = Number(order.output_vat_liability || 0);
        const addOrd = Number(order.additional_ordinary_revenue || 0);
        const contrib = Number(order.net_fsc_contribution || 0);

        const ownedRatio = orderItemCostTotal > 0
          ? orderOwnedCostShare / orderItemCostTotal
          : (itemEntries.length > 0 && itemEntries.every((e) => e.isOwned) ? 1 : 0);
        const ownedAcq = acq * ownedRatio;
        const marketplaceAcq = acq - ownedAcq;

        this.costs.vendorCost += acq;
        this.costs.ownedAcquisitionCost += ownedAcq;
        this.costs.marketplaceVendorCost += marketplaceAcq;
        this.costs.cacPool += cac;
        this.costs.agentCommissionPaid += comm;
        this.costs.loyaltyConcessions += loy;
        this.costs.packaging += pkg;
        this.costs.logistics += log;
        this.costs.gateway += pay;
        this.costs.vatEquivalentTotal += vatEq;
        this.costs.tax += outVat;
        this.costs.additionalOrdinaryRevenue += addOrd;
        this.costs.totalDeductions += acq + cac + pkg + log + pay + vatEq;
        this.costs.fscMarkup += contrib;
        orderContribution = contrib;
        orderCacGen = cac;
        orderCacUsed = comm + loy;

        itemEntries.forEach((entry) => {
          const share = orderItemCostTotal > 0
            ? entry.totalAcquisitionCost / orderItemCostTotal
            : entry.quantity / itemCount;
          const itemSnapCost = acq * share;
          const itemSnapContrib = contrib * share;
          const itemSnapComm = comm * share;
          this.productMetrics[entry.productId].vendorCost += itemSnapCost;
          this.productMetrics[entry.productId].markupGenerated += itemSnapContrib;
          this.vendorMetrics[entry.vendorId].vendorCost += itemSnapCost;
          this.vendorMetrics[entry.vendorId].markupGenerated += itemSnapContrib;
          this.vendorMetrics[entry.vendorId].commissionPaid += itemSnapComm;
        });
      }

      this.costs.actualPackagingCost += Number(order.actual_packaging_cost || 0);
      this.costs.actualGatewayFee += Number(order.actual_gateway_fee || 0);

      const custKey = order.customer_id || order.customer_phone || order.id;
      if (!this.customerStats[custKey]) {
        this.customerStats[custKey] = { orderCount: 0, totalSpend: 0, contribution: 0, cacGen: 0, cacUsed: 0 };
      }
      this.customerStats[custKey].orderCount += 1;
      this.customerStats[custKey].totalSpend += orderTotal;
      this.customerStats[custKey].contribution += orderContribution;
      this.customerStats[custKey].cacGen += orderCacGen;
      this.customerStats[custKey].cacUsed += orderCacUsed;
    });

    this.costs.remainingCacPool = Math.max(0, this.costs.cacPool - this.costs.agentCommissionPaid - this.costs.loyaltyConcessions);

    // 1. Two-Stage FSC Contribution Distribution (V3.0 Section 7 & 8)
    const positiveContribution = Math.max(0, this.costs.fscMarkup);
    const ordPct = (this.policy.ordinary_allocation_rate ?? 80) / 100;
    const liqPct = (this.policy.liquidity_allocation_rate ?? 20) / 100;
    const emgShare = (this.policy.emergency_reserve_share ?? 60) / 100;
    const wcShare = (this.policy.working_capital_share ?? 25) / 100;
    const debtShare = (this.policy.debt_protection_share ?? 15) / 100;

    const ordinaryOperations = positiveContribution * ordPct;
    const protectedLiquidity = positiveContribution * liqPct;
    const emergencyReserve = protectedLiquidity * emgShare;
    const workingCapitalProtection = protectedLiquidity * wcShare;
    const debtProtection = protectedLiquidity * debtShare;

    // Stage 2: Eligible Surplus after verified ordinary monthly obligations
    const eligibleSurplus = Math.max(0, ordinaryOperations - this.monthlyOrdinaryObligations);
    const infraShare = (this.policy.surplus_infra_share ?? 35) / 100;
    const reinvShare = (this.policy.surplus_reinvest_share ?? 35) / 100;
    const ownerShare = (this.policy.surplus_owner_share ?? 20) / 100;
    const bonusShare = (this.policy.surplus_bonus_share ?? 10) / 100;

    const infrastructure = eligibleSurplus * infraShare;
    const reinvestment = eligibleSurplus * reinvShare;
    const ownership = eligibleSurplus * ownerShare;
    const employeeBonus = eligibleSurplus * bonusShare;

    this.costs.distribution = {
      ordinaryOperations,
      protectedLiquidity,
      emergencyReserve,
      workingCapitalProtection,
      debtProtection,
      eligibleSurplus,
      infrastructure,
      reinvestment,
      ownership,
      employeeBonus,
      ownershipActive: !!this.policy.owner_payout_active,
      bonusActive: !!this.policy.bonus_payout_active,
      // Backward-compatible keys
      operations: ordinaryOperations,
      ownerDrawings: ownership,
      reserve: emergencyReserve,
    };

    // 2. Product Metrics
    const allProducts = Object.values(this.productMetrics);
    const maxProductMarkup = Math.max(...allProducts.map((p) => p.markupGenerated), 1);

    allProducts.forEach((pm) => {
      pm.mcp = this.monthlyContributionTarget > 0 ? (pm.markupGenerated / this.monthlyContributionTarget) * 100 : 0;
      pm.ppi = (pm.markupGenerated / maxProductMarkup) * 100;
      pm.roi = pm.vendorCost > 0 ? (pm.markupGenerated / pm.vendorCost) * 100 : 0;

      if (pm.markupGenerated <= 0) pm.classification = 'Dead Product';
      else if (pm.ppi > 80) pm.classification = 'Star Product';
      else if (pm.ppi >= 50 && pm.unitsSold >= this.cashCowMinUnits) pm.classification = 'Cash Cow';
      else if (pm.ppi >= 35) pm.classification = 'Growth Product';
      else pm.classification = 'Underperforming Product';
    });

    // 3. Vendor Metrics
    const allVendors = Object.values(this.vendorMetrics);
    const maxVendorMarkup = Math.max(...allVendors.map((v) => v.markupGenerated), 1);

    allVendors.forEach((vm) => {
      vm.mcp = this.monthlyContributionTarget > 0 ? (vm.markupGenerated / this.monthlyContributionTarget) * 100 : 0;
      vm.ppi = (vm.markupGenerated / maxVendorMarkup) * 100;
      vm.contributionRatio = vm.vendorCost > 0 ? (vm.markupGenerated / vm.vendorCost) * 100 : 0;
      vm.roi = vm.contributionRatio;
      const sla = this.vendors[vm.id]?.sla_score;
      vm.healthScore = sla != null ? sla : Math.min(100, Math.max(0, 50 + vm.contributionRatio));
    });
  }

  public getRevenue() { return this.aggregatedRevenue; }
  public getItemsSold() { return this.aggregatedItemsSold; }
  public getCosts() { return this.costs; }
  public getContributionDistribution() { return this.costs.distribution; }

  public getProductAnalytics() {
    return Object.values(this.productMetrics).sort((a, b) => b.ppi - a.ppi);
  }

  public getVendorAnalytics() {
    return Object.values(this.vendorMetrics).sort((a, b) => b.ppi - a.ppi);
  }

  public getTreasuryAnalytics(cashBackedReserveBalance: number = 0) {
    const liveReserve = this.costs.distribution.emergencyReserve;
    const actualReserveBalance = cashBackedReserveBalance > 0 ? cashBackedReserveBalance : liveReserve;
    const monthlyOps = this.monthlyOrdinaryObligations;
    const targetReserve = monthlyOps * 6; // V3.0 Section 7: 6-month target

    if (monthlyOps <= 0) {
      return {
        reserveBalance: actualReserveBalance,
        operatingCosts: 0,
        targetReserve: 0,
        runway: 0,
        reserveCoverage: 0,
        liquidityRatio: 'Unconfigured',
        operatingSustainability: 'Target Needed',
      };
    }

    const runway = actualReserveBalance / monthlyOps;
    let operatingSustainability = 'Critical';
    if (runway > 6) operatingSustainability = 'Sustainable';
    else if (runway >= 4) operatingSustainability = 'Healthy';
    else if (runway >= 2) operatingSustainability = 'Acceptable';

    return {
      reserveBalance: actualReserveBalance,
      operatingCosts: monthlyOps,
      targetReserve,
      runway,
      reserveCoverage: (actualReserveBalance / targetReserve) * 100,
      liquidityRatio: runway > 6 ? 'High' : runway > 3 ? 'Medium' : 'Low',
      operatingSustainability,
    };
  }

  public getBreakEvenIntelligence(workingDays?: number) {
    const days = workingDays ?? this.sellingDaysPerMonth;
    const avgContributionPerItem = this.aggregatedItemsSold > 0
      ? this.costs.fscMarkup / this.aggregatedItemsSold
      : 0;

    if (this.monthlyContributionTarget <= 0 || avgContributionPerItem <= 0) {
      return {
        monthlyTarget: this.monthlyContributionTarget,
        avgFscMarkupPerItem: avgContributionPerItem,
        requiredMonthlyItems: 0,
        requiredDailyItems: 0,
        requiredCustomerReceipts: 0,
        achievementRate: 0,
        hasTarget: this.monthlyContributionTarget > 0,
      };
    }

    const requiredMonthlyItems = Math.ceil(this.monthlyContributionTarget / avgContributionPerItem);
    const requiredDailyItems = Math.ceil(requiredMonthlyItems / Math.max(1, days));
    const weightedMargin = this.aggregatedRevenue > 0 ? this.costs.fscMarkup / this.aggregatedRevenue : 0;
    const requiredCustomerReceipts = weightedMargin > 0 ? this.monthlyContributionTarget / weightedMargin : 0;

    return {
      monthlyTarget: this.monthlyContributionTarget,
      avgFscMarkupPerItem: avgContributionPerItem,
      requiredMonthlyItems,
      requiredDailyItems,
      requiredCustomerReceipts,
      achievementRate: (this.costs.fscMarkup / this.monthlyContributionTarget) * 100,
      hasTarget: true,
    };
  }

  public getVatCompliance(annualQualifyingTurnover?: number) {
    const threshold = this.policy.vat_turnover_threshold ?? 50_000_000;
    const turnover = annualQualifyingTurnover ?? this.aggregatedRevenue;
    const headroom = Math.max(0, threshold - turnover);
    const utilizationPct = threshold > 0 ? (turnover / threshold) * 100 : 0;

    return {
      vatRegistered: !!this.policy.vat_registered,
      vatPricingRate: this.policy.vat_pricing_rate ?? 17.5,
      threshold,
      qualifyingTurnover: turnover,
      remainingHeadroom: headroom,
      utilizationPct,
      additionalOrdinaryRevenue: this.costs.additionalOrdinaryRevenue,
      outputVatLiability: this.costs.tax,
      alertLevel: this.policy.vat_registered
        ? 'registered'
        : utilizationPct >= 100
          ? 'urgent'
          : utilizationPct >= 80
            ? 'approaching'
            : 'monitoring',
    };
  }

  public getPackagingEfficiency() {
    const allocation = this.costs.packaging;
    const actual = this.costs.actualPackagingCost;
    const hasActual = actual > 0;
    const saving = hasActual ? allocation - actual : 0;
    const savingRatePct = allocation > 0 && hasActual ? (saving / allocation) * 100 : 0;
    const costPerItem = this.aggregatedItemsSold > 0 && hasActual ? actual / this.aggregatedItemsSold : 0;

    return {
      allocation,
      actualCost: actual,
      saving,
      savingRatePct,
      costPerItem,
      hasActualData: hasActual,
    };
  }

  public getPaymentEfficiency() {
    const allocation = this.costs.gateway;
    const actual = this.costs.actualGatewayFee;
    const hasActual = actual > 0;
    const variance = hasActual ? allocation - actual : 0;
    const effectiveRatePct = this.aggregatedRevenue > 0 && hasActual ? (actual / this.aggregatedRevenue) * 100 : 0;

    return {
      allocation,
      actualFees: actual,
      variance,
      effectiveRatePct,
      hasActualData: hasActual,
    };
  }

  public getCustomerIntelligence(): CustomerCohortIntelligence {
    const customers = Object.values(this.customerStats);
    const totalCustomers = customers.length;
    const repeatCustomers = customers.filter((c) => c.orderCount >= 2).length;
    const repeatPurchaseRatePct = totalCustomers > 0 ? (repeatCustomers / totalCustomers) * 100 : 0;
    const totalOrderCount = this.orders.length;

    return {
      totalCustomers,
      repeatCustomers,
      repeatPurchaseRatePct,
      retentionRatePct: repeatPurchaseRatePct,
      averageOrderValue: totalOrderCount > 0 ? this.aggregatedRevenue / totalOrderCount : 0,
      averageItemsPerOrder: totalOrderCount > 0 ? this.aggregatedItemsSold / totalOrderCount : 0,
      cacGenerated: this.costs.cacPool,
      cacConsumedByBenefits: this.costs.agentCommissionPaid + this.costs.loyaltyConcessions,
      remainingCacAvailable: this.costs.remainingCacPool,
      acquisitionPaybackMultiple: (this.costs.agentCommissionPaid + this.costs.loyaltyConcessions) > 0
        ? this.costs.fscMarkup / (this.costs.agentCommissionPaid + this.costs.loyaltyConcessions)
        : 0,
    };
  }

  public getExecutiveKPIs() {
    const orderCount = this.orders.length || 1;
    const ownedTurnover = this.ownedInventoryCostAtStock > 0
      ? this.costs.ownedAcquisitionCost / this.ownedInventoryCostAtStock
      : 0;

    return {
      revenue: this.aggregatedRevenue,
      fscMarkup: this.costs.fscMarkup,
      totalDeductions: this.costs.totalDeductions,
      netMargin: this.aggregatedRevenue > 0 ? (this.costs.fscMarkup / this.aggregatedRevenue) * 100 : 0,
      grossMargin: this.aggregatedRevenue > 0 ? ((this.aggregatedRevenue - this.costs.vendorCost) / this.aggregatedRevenue) * 100 : 0,
      roi: this.costs.vendorCost > 0 ? (this.costs.fscMarkup / this.costs.vendorCost) * 100 : 0,
      ownedInventoryTurnover: ownedTurnover,
      averageOrderValue: this.orders.length > 0 ? this.aggregatedRevenue / orderCount : 0,
      topProduct: this.getProductAnalytics()[0]?.name || 'N/A',
      topVendor: this.getVendorAnalytics()[0]?.name || 'N/A',
    };
  }
}
