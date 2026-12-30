<template>
  <div>
    <PageHeader :title="t('dashboard.greeting', { name: auth.displayName })" :subtitle="longDate">
      <!-- a wrapper carries the width: DateField passes its class on to an inner field this page's scoped style cannot reach -->
      <div class="day-input"><DateField v-model="day" :max="today" hide-details :label="t('dashboard.pickDay')" /></div>
      <!-- this page is one day; a range of days is the sales report, opened on the picked day -->
      <v-btn v-if="canReports" variant="text" prepend-icon="mdi-calendar-range" :to="{ name: 'reports', query: { tab: 'sales', from: day, to: day } }">{{ t('dashboard.manyDays') }}</v-btn>
      <v-btn v-if="auth.can('production.manage')" variant="outlined" prepend-icon="mdi-water-sync" :to="{ name: 'production', query: { new: '1', back: '/' } }">{{ t('production.new') }}</v-btn>
      <!-- a driver on an open trip: the trip card below is the main action, so the sale button steps back to outlined -->
      <v-btn v-if="auth.can('sales.create')" color="primary" :variant="myRun ? 'outlined' : 'flat'" prepend-icon="mdi-plus" :title="t('ux.shortcutNew')" :to="{ name: 'sales', query: { new: '1' } }">{{ t('sales.new') }}<kbd class="kbd-hint">N</kbd></v-btn>
    </PageHeader>

    <ErrorState v-if="error" :message="error" class="mb-4" @retry="load(day)" />
    <div v-if="!data && !error" class="kpis">
      <v-skeleton-loader v-for="n in 4" :key="n" type="article" class="skel" />
    </div>

    <template v-if="data">
      <!-- A driver opens the app to drive: their open trip comes first, one tap away -->
      <v-card v-if="myRun" class="my-run" :to="{ name: 'delivery-run', params: { id: myRun.id } }">
        <v-icon icon="mdi-truck-delivery-outline" size="28" color="primary" class="my-run-icon" />
        <div class="my-run-text">
          <h2>{{ t('dashboard.myRunTitle', { no: myRun.run_no }) }}</h2>
          <span class="text-muted">{{ myRun.vehicle?.plate_no }} · {{ t('dashboard.myRunStops', { done: qty(myRun.stop_counts.delivered), total: qty(myRun.stop_counts.total) }) }}</span>
        </div>
        <span class="my-run-go">{{ t('dashboard.goRun') }}<v-icon icon="mdi-chevron-right" size="20" /></span>
      </v-card>
      <!-- A driver with no open trip (the last one closed): starting the next one is the next thing to do -->
      <v-card v-else-if="canStartRun" class="my-run" :to="{ name: 'delivery', query: { new: '1' } }">
        <v-icon icon="mdi-truck-plus-outline" size="28" color="primary" class="my-run-icon" />
        <div class="my-run-text">
          <h2>{{ t('delivery.newRun') }}</h2>
          <span class="text-muted">{{ t('dashboard.noOpenRun') }}</span>
        </div>
        <span class="my-run-go">{{ t('dashboard.startRun') }}<v-icon icon="mdi-chevron-right" size="20" /></span>
      </v-card>
      <!-- Which day the cards below are for: the picked date is easy to miss in the header, and a past day
           must not read as today. Boxes that do not follow the date carry a "now" tag of their own. -->
      <div class="day-strip" :class="{ past: !isToday }" role="status">
        <v-icon :icon="isToday ? 'mdi-calendar-today' : 'mdi-calendar-alert'" size="18" />
        <span class="day-strip-main">{{ t('dashboard.dayView', { day: dayLong }) }}</span>
        <v-btn v-if="!isToday" size="small" variant="flat" color="primary" @click="day = today">{{ t('dashboard.backToday') }}</v-btn>
      </div>
      <!-- 1. Today's money (or today's tanks for roles that do not see money) -->
      <div v-if="money" class="kpis">
        <KpiCard
          :label="t('dashboard.sales')" :value="kip(money.revenue)" :unit="t('common.kip')" icon="mdi-cash-register" tone="success" :empty="!money.revenue"
          :hint="t('dashboard.hintSales', { day: dayWord })" :to="auth.can('sales.view') ? { name: 'sales', query: { date: day } } : null"
        >
          <!-- each "channel N" stays whole; lines break only between channels -->
          <div v-if="channelLine"><template v-for="(c, i) in channelParts" :key="i"><template v-if="i"> · </template><span class="nobr">{{ c }}</span></template></div>
          <div v-if="data.tanks?.out">{{ t('dashboard.tanksOutN', { n: qty(data.tanks.out) }) }}</div>
          <div v-if="money.deposit_today">{{ t('dashboard.depositToday', { n: kip(money.deposit_today) }) }}</div>
          <div v-if="delta">
            <span :class="delta.up ? 'up' : 'down'"><v-icon :icon="delta.up ? 'mdi-arrow-up' : 'mdi-arrow-down'" size="13" />{{ delta.pct }}%</span>
            {{ t('dashboard.vsYesterday', { n: kip(prevMoney.revenue) }) }}
          </div>
          <div v-else-if="!channelLine">{{ noSalesText }}</div>
        </KpiCard>
        <KpiCard
          :label="t('dashboard.received')" :value="kip(money.received_total)" :unit="t('common.kip')" icon="mdi-cash-check" tone="primary" :empty="!money.received_total"
          :hint="t('dashboard.hintReceived', { day: dayWord })" :to="auth.can('payments.view') ? { name: 'payments', query: { date: day } } : null"
        >
          <template v-if="money.received_total">
            <div>{{ t('dashboard.receivedSplit', { cash: kip(money.by_method.cash), transfer: kip(money.by_method.transfer) }) }}</div>
            <div v-if="money.received_for?.old_bills">{{ t('dashboard.receivedFor', { day: dayWord, today: kip(money.received_for.today_bills), old: kip(money.received_for.old_bills) }) }}</div>
          </template>
          <template v-else>{{ t('dashboard.noReceived') }}</template>
        </KpiCard>
        <KpiCard :label="t('dashboard.owingToday', { day: dayShort })" :value="kip(money.owing_today)" :unit="t('common.kip')" icon="mdi-receipt-text-clock-outline" tone="warning" :empty="!money.owing_today" :hint="t('dashboard.hintOwingToday', { day: dayWord })">
          <template v-if="money.owing_today">{{ t('dashboard.bills', { n: money.owing_today_bills }) }}</template>
          <template v-else-if="money.revenue">{{ t('dashboard.allPaid') }}</template>
          <template v-else>{{ noSalesText }}</template>
        </KpiCard>
        <KpiCard
          :label="t('dashboard.owing')" :value="kip(money.owing_total)" :unit="t('common.kip')" icon="mdi-account-clock-outline" tone="error"
          :empty="!money.owing_total" :alert="money.owing_total > 0" :to="auth.can('reports.view') ? { name: 'reports', query: { tab: 'receivables' } } : null"
          :hint="t('dashboard.hintOwing')"
        >
          {{ t('dashboard.owingNow', { n: money.owing_customers }) }}
          <div v-if="receivables?.total_tanks_x100">{{ tankShare(receivables.total_tanks_x100) }} {{ t('common.tanks') }}</div>
        </KpiCard>
      </div>
      <div v-else class="kpis two">
        <KpiCard :label="t('dashboard.tanksOut')" :value="qty(data.tanks.out)" :unit="t('common.tanks')" icon="mdi-truck-outline" tone="info" :empty="!data.tanks.out">
          {{ channelLine || noSalesText }}
        </KpiCard>
        <KpiCard :label="t('dashboard.washed', { day: dayWord })" :value="qty(data.tanks.washed)" :unit="t('common.tanks')" icon="mdi-water-sync" tone="primary" :empty="!data.tanks.washed">
          {{ data.tanks.washed ? '' : t('dashboard.noWash') }}
        </KpiCard>
      </div>

      <!-- 2. Income, expense, profit over a range  +  things to do -->
      <div class="grid" :class="{ single: !canProfit || folded }">
        <v-card v-if="canProfit" v-show="!folded">
          <div class="card-head wrap">
            <h2>{{ t('dashboard.chartTitle') }} <span class="chart-dates">{{ rangeDates }}</span></h2>
            <RangeToggle v-model="range" />
          </div>
          <div class="totals">
            <div>
              <span class="tot-lbl"><span class="sw inc" />{{ t('dashboard.income') }}</span>
              <span class="tot-val num">{{ kip(profit?.revenue ?? 0) }}</span>
              <span v-if="incomeDelta" class="tot-sub" :class="incomeDelta.up ? 'up' : 'down'">
                <v-icon :icon="incomeDelta.up ? 'mdi-arrow-up' : 'mdi-arrow-down'" size="13" />{{ incomeDelta.pct }}% {{ t('dashboard.vsPrev') }}
              </span>
            </div>
            <div>
              <span class="tot-lbl"><span class="sw exp" />{{ t('dashboard.expense') }}</span>
              <span class="tot-val num">{{ kip(profit?.expenses ?? 0) }}</span>
            </div>
            <div>
              <span class="tot-lbl"><!-- over 14 days profit is the line in the chart: the key is a small line chart, not a dash that reads as "minus" -->
                <svg v-if="chartDense" class="sw-line" viewBox="0 0 16 10" aria-hidden="true"><polyline points="1,8 5,3 9,6 15,1" /></svg>
                <span v-else class="sw pro" />{{ t('dashboard.profit') }}</span>
              <span class="tot-val num" :class="{ neg: (profit?.profit ?? 0) < 0 && !monthOpen, soft: (profit?.profit ?? 0) < 0 && monthOpen, pos: (profit?.profit ?? 0) > 0 }">{{ kip(profit?.profit ?? 0) }}</span>
              <span v-if="(profit?.profit ?? 0) < 0 && monthOpen" class="tot-sub">{{ t('dashboard.profitPartial') }}</span>
              <!-- a loss day is drawn below 0 in striped dark red, unlike the expense bar -->
              <span v-if="hasLossDay" class="tot-sub loss-key"><span class="sw loss" :class="{ dot: chartDense }" />{{ t('dashboard.lossDay') }}</span>
            </div>
          </div>
          <div class="chart-box">
            <v-progress-linear v-if="rangeLoading" indeterminate color="primary" height="2" class="chart-load" />
            <MoneyChart v-if="profit" :days="profit.by_day" :labels="{ income: t('dashboard.income'), expense: t('dashboard.expense'), profit: t('dashboard.profit') }" :label="t('dashboard.chartTitle')" :class="{ faded: !hasMoneyInRange }" />
            <div v-if="profit && !hasMoneyInRange" class="chart-empty text-muted">{{ t('dashboard.noMoney') }}</div>
          </div>
          <p class="chart-hint text-muted">{{ t('dashboard.chartHint') }}</p>
        </v-card>

        <v-card class="todo-card">
          <div class="card-head">
            <h2>{{ t('dashboard.todo') }}</h2>
            <span v-if="todo.length" class="count-pill">{{ todo.length }}</span>
          </div>
          <ul v-if="todo.length" class="todo">
            <li v-for="item in todoShown" :key="item.key">
              <router-link :to="item.to" class="todo-row">
                <span class="todo-ic" :class="`tone-${item.tone}`"><v-icon :icon="item.icon" size="18" /></span>
                <span class="todo-text">
                  <span class="todo-title">{{ item.title }}</span>
                  <span class="todo-sub">{{ item.sub }}</span>
                </span>
                <span class="todo-go">{{ item.action }}<v-icon icon="mdi-chevron-right" size="16" /></span>
              </router-link>
            </li>
          </ul>
          <div v-if="todo.length > TODO_MAX" class="todo-more">
            <v-btn variant="text" size="small" @click="todoAll = !todoAll">{{ todoAll ? t('common.showLess') : t('common.showAll', { n: todo.length }) }}</v-btn>
          </div>
          <!-- the driver's open trip is the card at the top of the page; here it only says there is nothing besides it -->
          <EmptyState v-if="!todo.length" compact icon="mdi-check-circle-outline" :title="myRun?.stop_counts?.pending > 0 ? t('dashboard.todoOnlyRun') : t('dashboard.todoNone')" />
        </v-card>
      </div>

      <!-- Getting ready: full tanks, empties, stops still waiting, what runs usually take, agents' tanks left with us -->
      <!-- planning for today (full tanks ready now, stops still waiting): not shown for a past day -->
      <v-card v-if="prep && isToday" class="prep">
        <div class="card-head wrap">
          <h2>{{ t('prep.title') }}</h2>
          <span class="prep-verdict" :class="`tone-${verdict.tone}`"><v-icon :icon="verdict.icon" size="18" />{{ verdict.text }}</span>
        </div>
        <!-- "what runs usually take" shows only once there are past runs; until then three cells fill the row -->
        <div class="prep-grid" :class="{ three: !prep.usual }">
          <div class="prep-cell">
            <span class="prep-label">{{ t('fullTanks.ready') }}
              <!-- how the figure is worked out: kept behind ⓘ, not printed for everyone -->
              <v-tooltip :text="t('prep.fullSub')" location="top" max-width="300" v-bind="tapTip">
                <template #activator="{ props: tip }">
                  <v-icon v-bind="tip" icon="mdi-information-outline" size="14" class="prep-hint" :aria-label="t('prep.fullSub')" tabindex="0" @click.prevent.stop />
                </template>
              </v-tooltip>
            </span>
            <b class="num prep-big" :class="{ neg: prep.full.counted && prep.full.qty < 0 }">{{ prep.full.counted ? qty(prep.full.qty) : '—' }}</b>
            <router-link v-if="!prep.full.counted && auth.can('stock.view')" :to="{ name: 'stock' }" class="prep-sub">{{ t('fullTanks.count') }}</router-link>
          </div>
          <div class="prep-cell">
            <span class="prep-label">{{ t('fullTanks.empty') }}</span>
            <b class="num prep-big" :class="{ neg: empties < 0 }">{{ empties == null ? '—' : qty(empties) }}</b>
            <span v-if="empties < 0" class="prep-sub text-error">{{ t('prep.emptyNeg') }}</span>
            <span v-else-if="empties != null" class="prep-sub text-muted">{{ t('prep.emptySub', { at: qty(pool.at_plant), full: qty(prep.full.qty) }) }}</span>
          </div>
          <component :is="auth.can('delivery.view') ? 'router-link' : 'div'" :to="{ name: 'delivery' }" class="prep-cell">
            <span class="prep-label">{{ t('prep.waiting') }}</span>
            <b class="num prep-big">{{ qty(prep.waiting.stops) }} <small>{{ t('prep.stopsUnit') }}</small></b>
            <span class="prep-sub text-muted">{{ prep.waiting.tanks ? t('prep.waitTanks', { n: qty(prep.waiting.tanks) }) : prep.waiting.stops ? t('prep.waitNoQty') : t('prep.waitNone') }}</span>
          </component>
          <div v-if="prep.usual" class="prep-cell">
            <span class="prep-label">{{ t('prep.usual') }}</span>
            <b class="num prep-big">{{ prep.usual ? `~${qty(prep.usual.tanks)}` : '—' }}</b>
            <span class="prep-sub text-muted">{{ prep.usual ? t('prep.usualSub', { n: prep.usual.days }) : t('prep.noUsual') }}</span>
          </div>
        </div>
        <div v-if="prep.agents_stored.length && !simple.on" class="prep-agents">
          <span class="text-muted">{{ t('prep.agentsStored') }}</span>
          <span v-for="a in agentsShown" :key="a.id" class="prep-agent" :class="{ bad: a.stored < 0 }">
            {{ a.name }} <b class="num" :class="{ neg: a.stored < 0 }">{{ qty(a.stored) }}</b>
            <span v-if="a.unwashed > 0" class="text-warning">· {{ t('prep.toWash', { n: qty(a.unwashed) }) }}</span>
          </span>
          <v-btn v-if="prep.agents_stored.length > AGENTS_MAX" variant="text" size="small" :aria-expanded="agentsAll" @click="agentsAll = !agentsAll">{{ agentsAll ? t('common.showLess') : t('common.showAll', { n: prep.agents_stored.length }) }}</v-btn>
          <div v-if="agentsNegative" class="prep-neg-note">
            <v-icon icon="mdi-information-outline" size="16" />{{ t('prep.negativeMeans') }}
            <router-link v-if="auth.can('production.view')" :to="{ name: 'production', query: { tab: 'intakes' } }">{{ t('intake.tab') }}</router-link>
          </div>
        </div>
      </v-card>

      <!-- On a phone the chart and the cash/transfer split wait behind one button, so today's work comes first -->
      <v-btn v-if="xs && (canProfit || canReports)" block variant="tonal" color="primary" class="mb-4" :aria-expanded="!folded" :prepend-icon="folded ? 'mdi-chart-bar' : 'mdi-chevron-up'" @click="chartsOpen = !chartsOpen">
        {{ folded ? t('dashboard.showCharts') : t('dashboard.hideCharts') }}
      </v-btn>

      <!-- 3. Cash or transfer · the plant's tanks · who holds the money -->
      <div class="trio">
        <v-card v-if="canReports" v-show="!folded">
          <div class="card-head wrap">
            <h2>{{ t('dashboard.methodTitle') }}</h2>
            <RangeToggle v-if="!canProfit" v-model="range" />
            <span v-else class="text-muted head-note">{{ rangeLabel }} · {{ rangeDates }}</span>
          </div>
          <div v-if="received?.total" class="pad">
            <DonutChart
              :items="[
                { key: 'cash', name: t('dashboard.cash'), value: received.cash, color: 'var(--c-chart-cash)' },
                { key: 'transfer', name: t('dashboard.transfer'), value: received.transfer, color: 'var(--c-chart-transfer)' },
              ]"
              :center-label="t('dashboard.total')" :center-value="compact(received.total)" :label="t('dashboard.methodTitle')"
            />
          </div>
          <EmptyState v-else-if="received" compact icon="mdi-cash-remove" :title="t('dashboard.noReceivedRange')" />
        </v-card>

        <v-card>
          <div class="card-head">
            <h2>{{ t('dashboard.tanksTitle') }}<span v-if="!isToday" class="now-tag">{{ t('dashboard.nowTag') }}</span></h2>
            <span v-if="pool" class="text-muted head-note">{{ t('dashboard.tanksAll', { n: qty(pool.owned) }) }}</span>
          </div>
          <div class="pad">
            <template v-if="pool">
              <div class="stack" role="img" :aria-label="t('dashboard.tanksTitle')">
                <span v-for="s in poolParts" :key="s.key" :class="s.key" :style="{ width: `${s.pct}%` }" />
              </div>
              <div class="kv"><span><span class="dot plant" />{{ t('dashboard.atPlant') }}</span><b class="num" :class="{ warn: pool.low || pool.at_plant < 0 }">{{ qty(pool.at_plant) }}</b></div>
              <div class="kv"><span><span class="dot cust" />{{ t('dashboard.atCustomers') }}</span><b class="num">{{ qty(pool.at_customers) }}</b></div>
              <div class="kv"><span><span class="dot truck" />{{ t('dashboard.onTrucks') }}</span><b class="num">{{ qty(pool.on_trucks) }}</b></div>
            </template>
            <div v-else class="no-pool">
              <span class="text-muted">{{ t('dashboard.noTankCount') }}</span>
              <router-link v-if="auth.can('stock.view')" :to="{ name: 'stock' }">{{ t('dashboard.setTanks') }}</router-link>
            </div>
            <div class="kv today"><span>{{ t('dashboard.todayOutWashed', { day: dayWord }) }}</span><b class="num">{{ qty(data.tanks.out) }} / {{ qty(data.tanks.washed) }}</b></div>
          </div>
        </v-card>

        <v-card v-if="holders">
          <div class="card-head">
            <h2>{{ t('dashboard.holdersTitle') }}<span v-if="!isToday" class="now-tag">{{ t('dashboard.nowTag') }}</span></h2>
            <router-link :to="{ name: 'money' }" class="head-note">{{ t('dashboard.holdersTotal', { n: kip(holders.totals.all) }) }}</router-link>
          </div>
          <div v-if="holders.accounts.length" class="pad">
            <div v-for="a in holdersShown" :key="a.id" class="kv">
              <span class="acc"><v-icon :icon="a.type === 'CASH' ? 'mdi-cash' : 'mdi-bank-outline'" size="18" :class="a.type === 'CASH' ? 'cash' : 'bank'" />{{ a.name }}</span>
              <b class="num" :class="{ neg: a.balance < 0 }">{{ kip(a.balance) }}</b>
            </div>
            <div v-if="holders.accounts.length > HOLDERS_MAX" class="todo-more">
              <v-btn variant="text" size="small" :aria-expanded="holdersAll" @click="holdersAll = !holdersAll">{{ holdersAll ? t('common.showLess') : t('common.showAll', { n: holders.accounts.length }) }}</v-btn>
            </div>
          </div>
          <div v-if="money" class="pad expense-today">
            <component :is="auth.can('expenses.view') ? 'router-link' : 'div'" :to="{ name: 'expenses', query: { date: day } }" class="kv">
              <span>{{ t('dashboard.expenseToday', { day: dayWord }) }}</span><b class="num">{{ kip(money.expenses) }}</b>
            </component>
          </div>
          <EmptyState v-else compact icon="mdi-wallet-outline" :title="t('dashboard.noAccounts')" />
        </v-card>
      </div>

      <!-- 4. Agents today · delivery today -->
      <div v-if="data.agents.length || runs?.length" class="grid even" :class="{ single: !data.agents.length || !runs?.length }">
        <v-card v-if="data.agents.length">
          <div class="card-head"><h2>{{ t('dashboard.agentsToday') }}</h2></div>
          <v-table v-if="data.agents.length">
            <thead>
              <tr><th>{{ t('sales.customer') }}</th><th>{{ t('sales.shift') }}</th><th class="num">{{ t('common.tanks') }}</th><th v-if="agentBonus" class="num">{{ t('dashboard.bonus') }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="a in data.agents" :key="`${a.customer_id}-${a.shift}`">
                <td>{{ a.name }}<span class="cell-sub">{{ a.code }}</span></td>
                <td>{{ t(`shift.${a.shift}`) }}</td>
                <td class="num">{{ qty(a.tanks) }}</td>
                <td v-if="agentBonus" class="num">{{ a.bonus ? qty(a.bonus) : '' }}</td>
              </tr>
            </tbody>
            <tfoot v-if="data.agents.length > 1">
              <tr><td colspan="2">{{ t('common.total') }}</td><td class="num">{{ qty(agentTanks) }}</td><td v-if="agentBonus" class="num">{{ qty(agentBonus) }}</td></tr>
            </tfoot>
          </v-table>
        </v-card>

        <!-- not repeated for a driver whose one trip of the day is already the card at the top -->
        <v-card v-if="runs?.length && !(myRun && runs.length === 1 && runs[0].id === myRun.id)">
          <div class="card-head">
            <h2>{{ t('dashboard.deliveryTitle') }}</h2>
            <router-link :to="{ name: 'delivery' }" class="inline-link">{{ t('nav.delivery') }}</router-link>
          </div>
          <template v-if="runs.length">
            <div class="dl-stats">
              <div><span class="dl-num num">{{ qty(stops.delivered) }}<span class="dl-of"> / {{ qty(stops.total) }}</span></span><span class="dl-lbl">{{ t('dashboard.stopsDone') }}</span></div>
              <div><span class="dl-num num">{{ qty(stops.pending) }}</span><span class="dl-lbl">{{ t('dashboard.stopsPending') }}</span></div>
              <div><span class="dl-num num" :class="{ warn: stops.skipped }">{{ qty(stops.skipped) }}</span><span class="dl-lbl">{{ t('dashboard.stopsSkipped') }}</span></div>
              <div><span class="dl-num num">{{ qty(loaded) }}</span><span class="dl-lbl">{{ t('dashboard.tanksLoaded') }}</span></div>
            </div>
            <v-progress-linear :model-value="stopsPct" color="primary" height="6" rounded class="dl-bar" :aria-label="t('dashboard.stopsDone')" />
            <div class="dl-extra">
              <span>{{ t('dashboard.emptiesBack', { n: qty(data.delivery?.empties_returned ?? 0) }) }}</span>
              <span v-if="data.delivery?.skipped?.length" class="warn">{{ t('dashboard.skippedWhy', { list: skippedLine }) }}</span>
            </div>
            <v-table density="compact">
              <tbody>
                <tr v-for="r in runs" :key="r.id" class="dl-row" @click="router.push({ name: 'delivery-run', params: { id: r.id } })">
                  <td>{{ r.run_no }}<span class="cell-sub">{{ r.vehicle?.plate_no }} · {{ r.driver?.nickname }} · {{ t(`shift.${r.shift}`) }}</span></td>
                  <td class="num">{{ r.stop_counts.delivered }} / {{ r.stop_counts.total }}</td>
                  <td class="dl-status"><StatusChip :value="r.status" /></td>
                </tr>
              </tbody>
            </v-table>
          </template>
        </v-card>
      </div>
    </template>
  </div>
</template>

<script setup>
import { tapTip } from '@/utils/tapTip';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useSimpleStore } from '@/stores/simple';
import { useDisplay } from 'vuetify';
import { api } from '@/api/http';
import { pageMemory } from '@/composables/useList';
import { useAuthStore } from '@/stores/auth';
import { useApiError } from '@/composables/useApiError';
import PageHeader from '@/components/PageHeader.vue';
import KpiCard from '@/components/KpiCard.vue';
import EmptyState from '@/components/EmptyState.vue';
import ErrorState from '@/components/ErrorState.vue';
import StatusChip from '@/components/StatusChip.vue';
import DateField from '@/components/DateField.vue';
import MoneyChart from '@/components/dashboard/MoneyChart.vue';
import DonutChart from '@/components/dashboard/DonutChart.vue';
import RangeToggle from '@/components/dashboard/RangeToggle.vue';
import { formatLongDate } from '@/utils/date';
import { addDays, kip, qty, shortDate, tankShare, todayISO } from '@/utils/format';

const { t, locale } = useI18n();
const auth = useAuthStore();
const router = useRouter();
const simple = useSimpleStore(); // leaves out agents' tanks at the plant
const toMessage = useApiError();
const { xs } = useDisplay();
const chartsOpen = ref(false);
const folded = computed(() => xs.value && !chartsOpen.value);

const today = todayISO();
const day = ref(today);
const data = ref(null);
const prev = ref(null);
const receivables = ref(null);
const stock = ref(null);
const runs = ref(null);
const staleRuns = ref([]);
const holders = ref(null);
const profit = ref(null);
const prevProfit = ref(null);
const received = ref(null);
const range = ref('month'); // owners read money by the month
const rangeLoading = ref(false);
const todoAll = ref(false);
const TODO_MAX = 5;
// Who holds the money: the largest balances first, the rest behind "show all"
const holdersAll = ref(false);
// Agents' tanks left with us: a negative first (taken more than was recorded as brought), then the most
const agentsAll = ref(false);
const AGENTS_MAX = 3;
const agentsShown = computed(() => {
  const list = [...(prep.value?.agents_stored || [])].sort((a, b) => ((a.stored < 0) !== (b.stored < 0) ? (a.stored < 0 ? -1 : 1) : b.stored - a.stored));
  return agentsAll.value ? list : list.slice(0, AGENTS_MAX);
});
const agentsNegative = computed(() => (prep.value?.agents_stored || []).some((a) => a.stored < 0));
const HOLDERS_MAX = 5;
const holdersShown = computed(() => {
  const list = [...(holders.value?.accounts || [])].sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  return holdersAll.value ? list : list.slice(0, HOLDERS_MAX);
});
// This month is not over yet: wages and other month-end costs make the profit so far look worse than it will be
const monthOpen = computed(() => range.value === 'month' && addDays(day.value, 1).slice(5, 7) === day.value.slice(5, 7));
const error = ref('');

const canProfit = computed(() => auth.can('reports.profit'));
const canReports = computed(() => auth.can('reports.view'));
const isToday = computed(() => day.value === today);
// the picked day inside labels: "today" or its date, so a past day never reads as today
const dayWord = computed(() => (isToday.value ? t('dashboard.dayToday') : t('dashboard.dayOn', { d: shortDate(day.value) })));
// a card label has no room for a date; the strip above the cards gives it
const dayShort = computed(() => (isToday.value ? t('dashboard.dayToday') : t('dashboard.dayThat')));
const dayLong = computed(() => (isToday.value ? `${t('dashboard.dayToday')} · ${shortDate(day.value)}` : dayWord.value));
const noSalesText = computed(() => (isToday.value ? t('dashboard.noSales') : t('dashboard.noSalesDay')));
const longDate = computed(() => formatLongDate(new Date(`${day.value}T12:00:00+07:00`), locale.value));
const money = computed(() => data.value?.money || null);
const prevMoney = computed(() => prev.value?.money || null);
const pool = computed(() => data.value?.plant_tanks || null);
// Getting ready for the day. Tanks needed = the larger of the stops still waiting and what runs usually take on
// this weekday; compared with the full tanks ready (and, when short, with the empties there are to wash).
const prep = computed(() => data.value?.prep || null);
const empties = computed(() => (pool.value && prep.value?.full.counted ? pool.value.at_plant - prep.value.full.qty : null));
const verdict = computed(() => {
  const p = prep.value;
  if (!p.full.counted) return { tone: 'warning', icon: 'mdi-clipboard-alert-outline', text: t('prep.countFirst') };
  const need = Math.max(p.waiting.tanks, p.usual ? p.usual.tanks : 0);
  if (!need) return { tone: 'info', icon: 'mdi-information-outline', text: p.waiting.stops ? t('prep.stopsNoQty', { s: p.waiting.stops, n: qty(p.full.qty) }) : t('prep.noNeed', { n: qty(p.full.qty) }) };
  if (need <= p.full.qty) return { tone: 'success', icon: 'mdi-check-circle-outline', text: t('prep.enough', { need: qty(need), n: qty(p.full.qty) }) };
  const short = need - Math.max(0, p.full.qty);
  if (empties.value != null && short > empties.value) return { tone: 'error', icon: 'mdi-alert-circle-outline', text: t('prep.shortEmpties', { n: qty(short), e: qty(Math.max(0, empties.value)) }) };
  return { tone: 'warning', icon: 'mdi-water-sync', text: t('prep.washMore', { n: qty(short) }) };
});
const agentTanks = computed(() => data.value.agents.reduce((s, a) => s + a.tanks, 0));
const agentBonus = computed(() => data.value.agents.reduce((s, a) => s + a.bonus, 0));

const pctChange = (now, before) => (now && before ? { up: now >= before, pct: Math.round((Math.abs(now - before) * 100) / before) } : null);
// Change against the day before; only when both days had sales, so a first sale is not "+100%"
const delta = computed(() => pctChange(money.value?.revenue, prevMoney.value?.revenue));
const incomeDelta = computed(() => pctChange(profit.value?.revenue, prevProfit.value?.revenue));
// over 14 days the chart draws profit as a line and a loss day as a red dot (MoneyChart dense)
const chartDense = computed(() => (profit.value?.by_day.length || 0) > 14);
const hasLossDay = computed(() => !!profit.value?.by_day.some((d) => d.profit < 0));
const hasMoneyInRange = computed(() => !!profit.value?.by_day.some((d) => d.revenue || d.expenses));

// The chosen range ends on the chosen day; the previous range has the same length just before it
// (this month = 1st..day, compared with the same days of last month)
const dates = computed(() => {
  const to = day.value;
  if (range.value === 'month') {
    const from = `${to.slice(0, 8)}01`;
    const prevFrom = addDays(from, -1).slice(0, 8) + '01';
    const prevEnd = addDays(from, -1);
    const sameDay = `${prevFrom.slice(0, 8)}${to.slice(8, 10)}`;
    return { from, to, prevFrom, prevTo: sameDay < prevEnd ? sameDay : prevEnd };
  }
  const len = Number(range.value);
  const from = addDays(to, 1 - len);
  return { from, to, prevFrom: addDays(from, -len), prevTo: addDays(from, -1) };
});
const rangeLabel = computed(() => t(`dashboard.range.${range.value}`));
// the chart's own days, so it is not read as the picked day only
const rangeDates = computed(() => `${shortDate(dates.value.from)} – ${shortDate(dates.value.to)}`);

// Where the plant's tanks are; the bar needs all three parts present
const poolParts = computed(() => {
  const p = pool.value;
  const parts = [
    { key: 'plant', v: Math.max(p.at_plant, 0) },
    { key: 'cust', v: p.at_customers },
    { key: 'truck', v: p.on_trucks },
  ];
  const sum = parts.reduce((s, x) => s + x.v, 0) || 1;
  return parts.map((x) => ({ ...x, pct: (x.v * 100) / sum }));
});

// Delivery runs of the chosen day (void runs left out): stops done of all stops, tanks loaded
const stops = computed(() => (runs.value || []).reduce((a, r) => ({
  total: a.total + r.stop_counts.total - r.stop_counts.carried,
  delivered: a.delivered + r.stop_counts.delivered,
  pending: a.pending + r.stop_counts.pending,
  skipped: a.skipped + r.stop_counts.skipped,
}), { total: 0, delivered: 0, pending: 0, skipped: 0 }));
// "ສາຂາ 2 · ສົ່ງ 14 · ໃນບ້ານ 3 ບິນ": who today's bills went to
// "branch 3", "delivery 3", "village 1 bills": the closing word ("bills") rides on the last part
const channelParts = computed(() => {
  const list = (data.value?.channels || []).filter((c) => c.bills).map((c) => t(`dashboard.ch.${c.channel}`, { n: qty(c.bills) }));
  if (list.length) list[list.length - 1] = t('dashboard.billsBy', { list: list[list.length - 1] });
  return list;
});
const channelLine = computed(() => {
  const list = channelParts.value;
  return list.length ? list.join(' · ') : '';
});
const skippedLine = computed(() => (data.value?.delivery?.skipped || []).map((s) => `${s.reason} ${qty(s.stops)}`).join(' · '));
const loaded = computed(() => (runs.value || []).reduce((a, r) => a + r.qty_loaded, 0));
// For someone who delivers but does not run the plant: their open trip (or the only open one) on top of the page
// The trip card: an open run the signed-in person drives (staff often wash and drive, so no role test);
// a delivery-only account with no linked driver gets the single open run instead.
const myRun = computed(() => {
  if (!auth.can('delivery.manage')) return null;
  const open = [...(runs.value || []), ...(staleRuns.value || [])].filter((r) => r.status === 'OPEN');
  const me = auth.user?.employee?.id;
  const mine = me != null && open.find((r) => (r.driver?.id ?? r.driver_id) === me);
  if (mine) return mine;
  return !auth.can('production.view') && open.length === 1 ? open[0] : null;
});
const canStartRun = computed(() => auth.can('delivery.manage') && !!auth.user?.employee?.is_driver && !myRun.value);
const stopsPct = computed(() => (stops.value.total ? Math.round((stops.value.delivered * 100) / stops.value.total) : 0));

const compact = (v) => (v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : kip(v));

// Only what needs someone to act, each with the place to act
const todo = computed(() => {
  const items = [];
  // oldest debt first (the list arrives by amount owed): the to-do reads 44, 41, 34 days, not 41, 34, 44
  const overdue = (receivables.value?.customers || []).filter((c) => c.overdue).sort((a, b) => b.days_oldest - a.days_oldest);
  for (const c of overdue.slice(0, 3)) {
    items.push({
      key: `debt-${c.customer_id}`, icon: 'mdi-clock-alert-outline', tone: 'error',
      ...(auth.can('payments.create') ? { to: { name: 'payments', query: { customer: c.customer_id, back: '/' } }, action: t('dashboard.actPay') } : { to: { name: 'reports', query: { tab: 'receivables' } }, action: t('dashboard.actView') }),
      title: t('dashboard.todoOverdue', { days: c.days_oldest, name: c.name }), sub: t('dashboard.todoOverdueSub', { amount: kip(c.owing), bills: c.open_bills }) + (c.owing_tanks_x100 ? ` · ${tankShare(c.owing_tanks_x100)} ${t('common.tanks')}` : ''),
    });
  }
  if (overdue.length > 3) {
    items.push({
      key: 'debt-more', icon: 'mdi-account-multiple-outline', tone: 'error', to: { name: 'reports', query: { tab: 'receivables' } }, action: t('dashboard.actView'),
      title: t('dashboard.moreOverdue', { n: overdue.length - 3 }), sub: t('dashboard.todoOverdueDays', { n: receivables.value.alert_days }),
    });
  }
  // A run from an earlier day still open: its tanks and money are not settled
  for (const r of staleRuns.value) {
    items.push({
      key: `run-${r.id}`, icon: 'mdi-truck-alert-outline', tone: 'warning', to: { name: 'delivery-run', params: { id: r.id } }, action: t('dashboard.actView'),
      title: t('dashboard.todoRun', { no: r.run_no }), sub: t('dashboard.todoRunSub', { date: shortDate(r.run_date), n: r.stop_counts.pending }),
    });
  }
  if (pool.value?.low) {
    items.push({
      key: 'plant-tanks', icon: 'mdi-water-alert-outline', tone: 'warning', to: { name: 'reports', query: { tab: 'tanks' } }, action: t('dashboard.actView'),
      title: t('dashboard.todoTanks'), sub: t('dashboard.todoTanksSub', { n: qty(pool.value.at_plant), min: qty(pool.value.min_stock) }),
    });
  }
  // TANK stock is the plant's total tanks, not what is free: the pool above warns for it
  for (const p of (stock.value || []).filter((x) => x.low && x.kind !== 'TANK')) {
    items.push({
      key: `stock-${p.id}`, icon: 'mdi-package-variant', tone: 'warning', to: { name: 'stock' }, action: t('dashboard.actBuy'),
      title: t('dashboard.todoLow', { name: p.name }), sub: t('dashboard.todoLowSub', { qty: `${qty(p.stock_qty)} ${p.unit}`, min: qty(p.min_stock) }),
    });
  }
  return items;
});
const todoShown = computed(() => (todoAll.value ? todo.value : todo.value.slice(0, TODO_MAX)));

// Coming back to the dashboard shows the last figures at once, then replaces them with fresh ones
const shown = { data, prev, receivables, stock, runs, staleRuns, holders };
const rangeShown = { profit, prevProfit, received };
const restore = (refs, saved) => { for (const k of Object.keys(refs)) refs[k].value = saved[k]; };
const snapshot = (refs) => Object.fromEntries(Object.keys(refs).map((k) => [k, refs[k].value]));

async function load(d) {
  error.value = '';
  const saved = pageMemory.get(`dashboard|${d}`);
  if (saved) restore(shown, saved);
  else data.value = null;
  const can = (p) => auth.can(p);
  const calls = [
    api(`/reports/dashboard?date=${d}`),
    api(`/reports/dashboard?date=${addDays(d, -1)}`),
    can('reports.view') ? api('/reports/receivables') : null,
    can('stock.view') ? api('/stock') : null,
    can('delivery.view') ? api(`/delivery/runs?page=1&limit=20&date_from=${d}&date_to=${d}`) : null,
    can('delivery.view') ? api(`/delivery/runs?page=1&limit=10&status=OPEN&date_to=${addDays(d, -1)}`) : null,
    can('money.view') ? api('/money/summary') : null,
  ];
  const results = await Promise.allSettled(calls);
  if (day.value !== d) return; // the user picked another day meanwhile
  const [main, before, rec, st, dl, stale, mon] = results;
  const value = (r) => (r.status === 'fulfilled' ? r.value : null);
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) error.value = toMessage(failed.reason);
  prev.value = value(before);
  receivables.value = value(rec);
  stock.value = value(st)?.data ?? null;
  runs.value = value(dl)?.data?.filter((r) => r.status !== 'VOID') ?? null;
  staleRuns.value = value(stale)?.data ?? [];
  holders.value = value(mon);
  data.value = value(main);
  if (!failed) pageMemory.set(`dashboard|${d}`, snapshot(shown));
}

// The range charts load on their own, so switching 7 / 30 / month does not reload the page
async function loadRange() {
  if (!canProfit.value && !canReports.value) return;
  const r = dates.value;
  const key = `${day.value}|${range.value}`;
  const saved = pageMemory.get(`dashboard-range|${key}`);
  if (saved) restore(rangeShown, saved);
  rangeLoading.value = true;
  try {
    const [cur, before, sum] = await Promise.all([
      canProfit.value ? api(`/reports/profit?date_from=${r.from}&date_to=${r.to}`) : null,
      canProfit.value ? api(`/reports/profit?date_from=${r.prevFrom}&date_to=${r.prevTo}`) : null,
      canReports.value ? api(`/reports/sales-summary?date_from=${r.from}&date_to=${r.to}`) : null,
    ]);
    if (key !== `${day.value}|${range.value}`) return;
    profit.value = cur;
    prevProfit.value = before;
    received.value = sum?.received ?? null;
    pageMemory.set(`dashboard-range|${key}`, snapshot(rangeShown));
  } catch (err) {
    error.value = toMessage(err);
  } finally {
    rangeLoading.value = false;
  }
}

watch(day, (d) => d && load(d), { immediate: true });
watch([day, range], () => day.value && loadRange(), { immediate: true });
</script>

<style scoped>
.day-input {
  width: 170px;
  flex: none;
}
.day-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2) var(--sp-3);
  margin-bottom: var(--sp-3);
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--r-sm);
  background: var(--c-primary-soft);
  color: var(--c-primary);
  font-size: var(--fs-sm);
}
.day-strip-main {
  font-weight: 600;
}
.day-strip.past {
  background: var(--c-warning-soft);
  color: var(--c-warning);
  border-left: 3px solid currentColor;
}
.day-strip.past .day-strip-main {
  color: var(--c-text);
}
/* on a past day: this box is the figure right now, not on the picked day */
.now-tag {
  margin-left: var(--sp-2);
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--c-info-soft);
  color: var(--c-info);
  font-size: var(--fs-xs);
  font-weight: 600;
  vertical-align: middle;
}
.chart-dates {
  margin-left: var(--sp-1);
  font-size: var(--fs-sm);
  font-weight: 400;
  color: var(--c-text-muted);
}
.kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--sp-4);
  margin-bottom: var(--sp-4);
}
.kpis.two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.skel {
  border: 1px solid var(--c-border);
  border-radius: var(--r-md);
}
.grid {
  display: grid;
  grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr);
  gap: var(--sp-4);
  margin-bottom: var(--sp-4);
  align-items: stretch;
}
.grid.even {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.grid.single {
  grid-template-columns: minmax(0, 1fr);
}
.trio {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: var(--sp-4);
  margin-bottom: var(--sp-4);
  align-items: stretch;
}
/* Cards in one row share a height; an empty card centres its message in the space */
.grid > .v-card,
.trio > .v-card {
  display: flex;
  flex-direction: column;
}
.grid > .v-card > .empty,
.trio > .v-card > .empty {
  flex: 1;
  justify-content: center;
}
.card-head.wrap {
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.head-note {
  font-size: var(--fs-xs);
}
/* small text links: at least 24px tall to tap */
a.head-note,
a.prep-sub,
.inline-link {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
}
@media (max-width: 599px) {
  a.head-note, a.prep-sub, .inline-link, .prep-neg-note a { min-height: 40px; }
  .inline-link { min-width: 40px; justify-content: center; padding-inline: var(--sp-2); }
  .expense-today .kv { min-height: 40px; }
}
.pad {
  padding: var(--sp-4) var(--sp-5);
}

/* income / expense / profit totals above the chart */
.totals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--sp-4);
  padding: var(--sp-4) var(--sp-5) 0;
}
.totals > div {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.tot-lbl {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.tot-val {
  text-align: left;
  font-size: var(--fs-xl);
  font-weight: 600;
  line-height: 1.3;
}
.tot-sub {
  font-size: var(--fs-xs);
  display: inline-flex;
  align-items: center;
}
.sw {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  flex: none;
}
.sw.inc { background: var(--c-chart-income); }
.sw.exp { background: var(--c-chart-expense); }
.sw.pro { background: var(--c-chart-profit); }
.sw.loss { background: repeating-linear-gradient(45deg, var(--c-chart-loss) 0 3px, var(--c-chart-loss-stripe) 3px 5px); }
.sw-line { width: 16px; height: 10px; flex: none; overflow: visible; }
.sw-line polyline { fill: none; stroke: var(--c-chart-profit); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.sw.loss.dot { background: var(--c-chart-loss); border-radius: 50%; }
.loss-key { display: inline-flex; align-items: center; gap: 4px; }
.chart-box {
  position: relative;
  padding: var(--sp-3) var(--sp-4) 0;
}
.chart-load {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
}
.faded {
  opacity: 0.45;
}
.chart-empty {
  position: absolute;
  inset: 0 0 26px;
  display: grid;
  place-items: center;
  font-size: var(--fs-sm);
}
.chart-hint {
  text-wrap: pretty;
  font-size: var(--fs-xs);
  padding: var(--sp-1) var(--sp-5) var(--sp-4);
  margin: 0;
}
.up { color: var(--c-success); }
.down { color: var(--c-error); }
.neg { color: var(--c-error); }
.soft { color: var(--c-warning-strong); }
.pos { color: var(--c-success); }
.warn { color: var(--c-warning); }

/* tanks */
.stack {
  display: flex;
  height: 12px;
  border-radius: 6px;
  overflow: hidden;
  background: var(--c-divider);
  margin-bottom: var(--sp-3);
}
.stack .plant, .dot.plant { background: var(--c-chart-cash); }
.stack .cust, .dot.cust { background: #8fb8e6; }
.stack .truck, .dot.truck { background: var(--c-chart-truck); }
.dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: var(--sp-2);
}
.kv {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--sp-3);
  font-size: var(--fs-sm);
  padding: var(--sp-2) 0;
}
.kv + .kv {
  border-top: 1px solid var(--c-divider);
}
.kv b {
  font-weight: 600;
}
.kv.today {
  color: var(--c-text-muted);
}
.no-pool {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  font-size: var(--fs-sm);
  padding-bottom: var(--sp-2);
}
.acc {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  min-width: 0;
}
.acc .cash { color: var(--c-success); }
.acc .bank { color: var(--c-info); }

/* delivery */
.dl-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--sp-3);
  padding: var(--sp-4) var(--sp-5) var(--sp-3);
}
.dl-stats > div {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.dl-num {
  display: block;
  text-align: left;
  font-size: var(--fs-xl);
  font-weight: 600;
  line-height: 1.2;
}
.dl-num.warn { color: var(--c-warning); }
.dl-of {
  font-size: var(--fs-md);
  font-weight: 400;
  color: var(--c-text-muted);
}
.dl-lbl {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.dl-extra {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-1) var(--sp-4);
  margin: 0 var(--sp-5) var(--sp-3);
  font-size: var(--fs-sm);
  color: var(--c-text-muted);
}
.dl-extra .warn { color: var(--c-warning); }
.expense-today {
  padding-top: 0;
  border-top: 1px solid var(--c-divider);
}
.expense-today .kv {
  color: inherit;
  text-decoration: none;
}
a.kv:hover b { text-decoration: underline; }
.dl-bar {
  margin: 0 var(--sp-5) var(--sp-3);
  width: auto;
}
.dl-row { cursor: pointer; }
.prep-hint {
  box-sizing: content-box;
  padding: 9px;
  margin: -9px -9px -9px -7px;
  vertical-align: -2px;
  color: var(--c-text-muted);
  cursor: help;
}
@media (max-width: 599px) {
  .prep-hint { padding: 13px; margin: -13px -13px -13px -11px; }
}
.my-run {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-4);
  margin-bottom: var(--sp-4);
  border: 1px solid var(--c-primary);
}
.my-run-icon { flex: 0 0 auto; }
.my-run-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.my-run-text h2 { font-size: var(--fs-md); margin: 0; }
.my-run-go {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-weight: 600;
  color: var(--c-primary);
}
.dl-status {
  width: 1%;
  white-space: nowrap;
}

/* things to do */
.count-pill {
  font-size: var(--fs-xs);
  font-weight: 600;
  min-width: 22px;
  text-align: center;
  padding: 0 7px;
  border-radius: 99px;
  background: var(--c-warning-soft);
  color: var(--c-warning);
}
.todo {
  list-style: none;
  margin: 0;
  padding: 0;
}
.todo li + li {
  border-top: 1px solid var(--c-divider);
}
.todo-row {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  padding: var(--sp-3) var(--sp-5);
  color: inherit;
  text-decoration: none;
}
.todo-row:hover { background: var(--c-hover); }
.todo-row:focus-visible {
  outline: 2px solid var(--c-primary);
  outline-offset: -2px;
}
.todo-ic {
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  border-radius: var(--r-sm);
  display: grid;
  place-items: center;
}
.tone-info { background: var(--c-info-soft); color: var(--c-info); }
.tone-success { background: var(--c-success-soft, rgba(46, 125, 50, 0.1)); color: var(--c-success-strong); }
.prep {
  margin-bottom: var(--sp-4);
}
.prep-verdict {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-1);
  padding: 2px var(--sp-3);
  border-radius: 999px;
  font-size: var(--fs-sm);
  font-weight: 600;
}
.prep-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-top: 1px solid var(--c-border);
}
.prep-grid.three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.prep-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--sp-3) var(--sp-4);
  color: inherit;
  text-decoration: none;
  min-width: 0;
}
.prep-cell + .prep-cell {
  border-left: 1px solid var(--c-border);
}
.prep-label {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.prep-big {
  text-align: left;
  font-size: 1.5rem;
  color: var(--c-navy);
  line-height: 1.3;
}
.prep-big.neg,
.prep-agent .neg {
  color: var(--c-error);
}
.prep-big small {
  font-size: var(--fs-sm);
  font-weight: 500;
  color: var(--c-text-muted);
}
.prep-sub {
  font-size: var(--fs-xs);
}
.prep-agent {
  padding: 2px 10px;
  border-radius: 99px;
  background: var(--c-surface-2);
  border: 1px solid var(--c-border);
}
.prep-agent.bad {
  background: var(--c-error-soft);
  border-color: transparent;
}
.prep-neg-note {
  flex-basis: 100%;
  display: flex;
  align-items: center;
  gap: var(--sp-1);
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.prep-neg-note a {
  margin-left: var(--sp-1);
  min-height: 24px;
  display: inline-flex;
  align-items: center;
}
.prep-agents {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2) var(--sp-2);
  padding: var(--sp-2) var(--sp-4) var(--sp-3);
  border-top: 1px solid var(--c-border);
  font-size: var(--fs-sm);
}
@media (max-width: 760px) {
  .prep-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .prep-cell:nth-child(3) {
    border-left: 0;
  }
  .prep-cell:nth-child(n + 3) {
    border-top: 1px solid var(--c-border);
  }
  .prep-grid.three .prep-cell:nth-child(3) {
    grid-column: 1 / -1;
  }
}
.tone-error { background: var(--c-error-soft); color: var(--c-error); }
.tone-warning { background: var(--c-warning-soft); color: var(--c-warning); }
.tone-primary { background: var(--c-primary-soft); color: var(--c-primary); }
.todo-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.todo-title {
  font-size: var(--fs-sm);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.todo-sub {
  font-size: var(--fs-xs);
  color: var(--c-text-muted);
}
.todo-go {
  flex: none;
  display: inline-flex;
  align-items: center;
  font-size: var(--fs-xs);
  font-weight: 500;
  color: var(--c-primary);
}
.todo-more {
  border-top: 1px solid var(--c-divider);
  padding: var(--sp-1) var(--sp-3);
  text-align: center;
}

@media (max-width: 1280px) {
  .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 960px) {
  .grid, .grid.even, .grid.single { grid-template-columns: 1fr; }
  .todo-card { order: -1; }
}
/* the to-do list is short: the card ends with it instead of stretching to the chart's height */
.todo-card { align-self: start; }
@media (max-width: 600px) {
  .kpis { gap: var(--sp-3); }
  /* half-width cards keep one detail line; the card opens the full list */
  .kpis :deep(.kpi-sub > div:not(:first-child)) { display: none; }
  .totals {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--sp-2);
    padding: var(--sp-3) var(--sp-4) 0;
  }
  .tot-val { font-size: var(--fs-md); }
  .chart-box { padding: var(--sp-3) var(--sp-2) 0; }
  .chart-hint, .pad { padding-left: var(--sp-4); padding-right: var(--sp-4); }
  .todo-row { padding: var(--sp-3) var(--sp-4); }
  .todo-title { white-space: normal; }
  .dl-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    padding: var(--sp-3) var(--sp-4);
  }
  .dl-bar { margin: 0 var(--sp-4) var(--sp-3); }
}
</style>
