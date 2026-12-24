#!/usr/bin/env python3
"""Generate the 10-workbook SheetPocket sample dataset.

Each workbook has three sheets with 20 columns and about 2,000 rows (header
included). The worksheet row counts vary between 1,860 and 2,140 so that the
average across all 30 sheets is exactly 2,000 rows. Data is deterministic.
"""

from __future__ import annotations

import calendar
import random
import zipfile
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import xlsxwriter


ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "sample-data" / "10个多表工作簿"
ARCHIVE = ROOT / "sample-data" / "SheetPocket-10个多表Excel-示例数据.zip"
README = ROOT / "sample-data" / "示例数据说明.md"
YEAR = 2025
MONTHS = list(range(1, 11))
ROW_SHIFTS = [-60, -30, 0, 30, 60, -60, -30, 0, 30, 60]

CITIES = [
    ("上海市", "上海", "华东"),
    ("江苏省", "南京", "华东"),
    ("江苏省", "苏州", "华东"),
    ("浙江省", "杭州", "华东"),
    ("浙江省", "宁波", "华东"),
    ("安徽省", "合肥", "华东"),
    ("福建省", "厦门", "华东"),
    ("山东省", "青岛", "华东"),
    ("广东省", "广州", "华南"),
    ("广东省", "深圳", "华南"),
    ("广东省", "佛山", "华南"),
    ("广西壮族自治区", "南宁", "华南"),
    ("海南省", "海口", "华南"),
    ("北京市", "北京", "华北"),
    ("天津市", "天津", "华北"),
    ("河北省", "石家庄", "华北"),
    ("山西省", "太原", "华北"),
    ("内蒙古自治区", "呼和浩特", "华北"),
    ("河南省", "郑州", "华中"),
    ("湖北省", "武汉", "华中"),
    ("湖南省", "长沙", "华中"),
    ("重庆市", "重庆", "西南"),
    ("四川省", "成都", "西南"),
    ("贵州省", "贵阳", "西南"),
    ("云南省", "昆明", "西南"),
    ("陕西省", "西安", "西北"),
    ("甘肃省", "兰州", "西北"),
    ("新疆维吾尔自治区", "乌鲁木齐", "西北"),
    ("辽宁省", "沈阳", "东北"),
    ("吉林省", "长春", "东北"),
    ("黑龙江省", "哈尔滨", "东北"),
]

FEATURED_REGIONS = ["华东", "华南", "华北", "华中", "西南", "西北", "东北", "华东", "华南", "西南"]
COMPANY_WORDS = [
    "辰光",
    "青禾",
    "远山",
    "云杉",
    "启航",
    "拾光",
    "知远",
    "合创",
    "恒泰",
    "汇川",
    "沐阳",
    "丰禾",
    "锦程",
    "新域",
    "明川",
    "松间",
    "和风",
    "星野",
    "嘉树",
    "德润",
    "海岳",
    "万象",
    "拓维",
    "安禾",
    "卓然",
    "朗月",
    "晨曦",
    "千帆",
    "北辰",
    "鼎信",
    "凌峰",
    "川流",
    "清源",
    "嘉合",
    "锐进",
    "宏远",
    "裕民",
    "同心",
    "天成",
    "晟业",
]
COMPANY_SUFFIXES = [
    "商贸有限公司",
    "供应链管理有限公司",
    "实业有限公司",
    "科技有限公司",
    "贸易有限公司",
    "电子商务有限公司",
    "物流有限公司",
    "办公服务有限公司",
]
SALESPEOPLE = ["周文静", "陈磊", "林晓彤", "赵一帆", "王敏", "李泽宇", "孙悦", "高翔", "何佳琪", "徐嘉成"]
FINANCE_PEOPLE = ["顾宁", "宋妍", "邵晨", "蒋楠", "罗晶", "丁蕾"]
CHANNELS = ["直营门店", "企业团购", "电商平台", "经销商", "电话销售"]
REMARK_SALES = ["", "", "", "首单客户", "季度协议价", "加急配送", "老客户复购", "门店自提", "蓝鲸计划专项", "年度框架协议"]
REMARK_PAYMENTS = ["", "", "正常回款", "客户提前回款", "已开票", "申请分期", "跨月到账", "需跟进"]
REMARK_INVENTORY = ["", "", "近效期关注", "整批入库", "盘点差异待核", "补货在途", "调拨备货", "旺季备货"]
PAYMENT_METHODS = ["银行转账", "银行承兑", "商业承兑", "微信支付", "支付宝", "现金"]
BANKS = ["工商银行", "建设银行", "招商银行", "中国银行", "宁波银行", "网商银行", "浦发银行"]
CHANNEL_LABELS = ["对公账户", "企业网银", "手机银行", "柜台", "第三方支付"]
DOC_STATUSES = ["已确认", "已确认", "已确认", "已确认", "待确认"]
WAREHOUSES = [
    ("WH-E01", "上海一号仓", "华东"),
    ("WH-E02", "杭州二号仓", "华东"),
    ("WH-S01", "广州一号仓", "华南"),
    ("WH-N01", "北京一号仓", "华北"),
    ("WH-C01", "武汉一号仓", "华中"),
    ("WH-W01", "成都一号仓", "西南"),
    ("WH-X01", "西安一号仓", "西北"),
    ("WH-NE1", "沈阳一号仓", "东北"),
]

# code, product name, category, unit price, unit cost
PRODUCTS = [
    ("CP-1001", "云杉实木办公桌", "办公家具", 1280.00, 820.00),
    ("CP-1002", "青禾人体工学椅", "办公家具", 899.00, 560.00),
    ("CP-1003", "远山三层文件柜", "办公家具", 760.00, 470.00),
    ("CP-1004", "木棉会议桌", "办公家具", 2380.00, 1620.00),
    ("CP-1005", "浅灰升降工作台", "办公家具", 1680.00, 1120.00),
    ("CP-1101", "云杉A4复印纸 70g", "文具耗材", 26.80, 18.50),
    ("CP-1102", "青禾中性笔 0.5mm", "文具耗材", 3.50, 1.80),
    ("CP-1103", "环保牛皮纸笔记本", "文具耗材", 12.50, 7.20),
    ("CP-1104", "重型订书机", "文具耗材", 45.00, 28.00),
    ("CP-1105", "高光彩色便利贴", "文具耗材", 9.90, 5.60),
    ("CP-1201", "14英寸轻薄笔记本电脑", "数码设备", 4699.00, 3910.00),
    ("CP-1202", "27英寸2K显示器", "数码设备", 1299.00, 980.00),
    ("CP-1203", "无线键鼠套装", "数码设备", 129.00, 82.00),
    ("CP-1204", "激光多功能打印机", "数码设备", 1899.00, 1450.00),
    ("CP-1205", "千兆8口交换机", "数码设备", 219.00, 150.00),
    ("CP-1301", "商用香氛洗手液", "清洁用品", 39.00, 22.00),
    ("CP-1302", "大卷无纺布抹布", "清洁用品", 24.00, 13.00),
    ("CP-1303", "强力地板清洁剂", "清洁用品", 56.00, 33.00),
    ("CP-1304", "智能感应垃圾桶", "清洁用品", 269.00, 178.00),
    ("CP-1401", "五层加厚纸箱 60cm", "包装材料", 8.50, 5.20),
    ("CP-1402", "透明封箱胶带", "包装材料", 11.90, 7.30),
    ("CP-1403", "气柱缓冲袋", "包装材料", 35.00, 21.00),
    ("CP-1404", "加厚快递袋", "包装材料", 0.90, 0.45),
    ("CP-1501", "冷萃乌龙茶 500ml", "食品饮料", 5.80, 3.70),
    ("CP-1502", "每日坚果礼盒", "食品饮料", 128.00, 84.00),
    ("CP-1503", "精品挂耳咖啡", "食品饮料", 49.00, 29.00),
    ("CP-1504", "天然矿泉水 350ml", "食品饮料", 2.00, 1.20),
    ("CP-1505", "低糖燕麦饼干", "食品饮料", 16.80, 9.80),
    ("CP-1601", "绿植桌面盆栽", "行政用品", 69.00, 42.00),
    ("CP-1602", "白板笔四色装", "文具耗材", 18.90, 10.50),
]
SUPPLIER_BY_CATEGORY = {
    "办公家具": "远山家具制造有限公司",
    "文具耗材": "青禾文具有限公司",
    "数码设备": "星河办公设备有限公司",
    "清洁用品": "清源日化有限公司",
    "包装材料": "丰禾包装材料有限公司",
    "食品饮料": "原野食品有限公司",
    "行政用品": "青禾文具有限公司",
}

SALES_HEADERS = [
    "订单编号",
    "订单日期",
    "年月",
    "区域",
    "省份",
    "城市",
    "渠道",
    "客户编号",
    "客户名称",
    "产品编号",
    "产品名称",
    "品类",
    "销售员",
    "数量",
    "单价",
    "折扣",
    "销售额",
    "成本",
    "毛利",
    "备注",
]
PAYMENT_HEADERS = [
    "回款单号",
    "关联订单号",
    "客户编号",
    "客户名称",
    "区域",
    "回款日期",
    "账期(天)",
    "应回款金额",
    "已回款金额",
    "未回款金额",
    "回款方式",
    "银行/渠道",
    "回款状态",
    "销售员",
    "财务确认人",
    "单据状态",
    "保证金",
    "手续费",
    "净回款",
    "备注",
]
INVENTORY_HEADERS = [
    "库存日期",
    "仓库编号",
    "仓库名称",
    "区域",
    "SKU",
    "产品名称",
    "品类",
    "供应商",
    "批次号",
    "数量",
    "单位成本",
    "库存金额",
    "库龄(天)",
    "安全库存",
    "库存状态",
    "占用数量",
    "可用数量",
    "最近入库日期",
    "最近出库日期",
    "备注",
]

SALES_WIDTHS = [19, 12, 9, 8, 17, 10, 11, 14, 30, 11, 24, 12, 10, 8, 10, 8, 13, 12, 12, 20]
PAYMENT_WIDTHS = [19, 19, 14, 30, 8, 12, 10, 14, 14, 14, 12, 20, 11, 10, 11, 10, 12, 10, 13, 20]
INVENTORY_WIDTHS = [12, 11, 15, 8, 13, 24, 12, 24, 16, 9, 11, 13, 10, 10, 11, 10, 10, 13, 13, 20]


def make_customers(rng: random.Random, month: int) -> list[dict[str, str]]:
    featured = FEATURED_REGIONS[month - 1]
    featured_cities = [item for item in CITIES if item[2] == featured]
    other_cities = [item for item in CITIES if item[2] != featured]
    customers: list[dict[str, str]] = []
    used_names: set[str] = set()
    index = 1
    while len(customers) < 150:
        province, city, region = rng.choice(featured_cities if index % 5 <= 1 else other_cities)
        word = rng.choice(COMPANY_WORDS)
        suffix = rng.choice(COMPANY_SUFFIXES)
        name = f"{city}{word}{suffix}"
        if name in used_names:
            name = f"{city}{word}{suffix[:-4]}{index % 97 + 1:02d}有限公司"
        used_names.add(name)
        customers.append(
            {
                "code": f"KH{month:02d}{index:04d}",
                "name": name,
                "region": region,
                "province": province,
                "city": city,
            }
        )
        index += 1
    return customers


def add_months(month: int) -> tuple[int, int]:
    total = (month - 1) + 1
    return YEAR + total // 12, total % 12 + 1


def build_sales(
    rng: random.Random,
    count: int,
    month: int,
    customers: list[dict[str, str]],
) -> tuple[list[list[Any]], list[dict[str, Any]]]:
    products = [
        {"code": row[0], "name": row[1], "category": row[2], "price": row[3], "cost": row[4]}
        for row in PRODUCTS
    ]
    last_day = calendar.monthrange(YEAR, month)[1]
    rows: list[list[Any]] = []
    orders: list[dict[str, Any]] = []
    for number in range(1, count + 1):
        customer = rng.choice(customers)
        product = rng.choice(products)
        order_date = date(YEAR, month, rng.randint(1, last_day))
        quantity = rng.randint(1, 110)
        unit_price = round(product["price"] * rng.uniform(0.94, 1.06), 2)
        discount = rng.choice([0.0, 0.0, 0.0, 0.02, 0.03, 0.05, 0.05, 0.08, 0.10, 0.12, 0.15])
        sales_amount = round(quantity * unit_price * (1 - discount), 2)
        cost_amount = round(quantity * product["cost"], 2)
        gross_profit = round(sales_amount - cost_amount, 2)
        salesperson = rng.choice(SALESPEOPLE)
        order_id = f"SO-{month:02d}-{number:05d}"
        rows.append(
            [
                order_id,
                order_date,
                f"{YEAR}-{month:02d}",
                customer["region"],
                customer["province"],
                customer["city"],
                rng.choice(CHANNELS),
                customer["code"],
                customer["name"],
                product["code"],
                product["name"],
                product["category"],
                salesperson,
                quantity,
                unit_price,
                discount,
                sales_amount,
                cost_amount,
                gross_profit,
                rng.choice(REMARK_SALES),
            ]
        )
        orders.append(
            {
                "order_id": order_id,
                "order_date": order_date,
                "customer_code": customer["code"],
                "customer_name": customer["name"],
                "region": customer["region"],
                "salesperson": salesperson,
                "sales_amount": sales_amount,
            }
        )
    return rows, orders


def build_payments(
    rng: random.Random,
    count: int,
    month: int,
    orders: list[dict[str, Any]],
) -> list[list[Any]]:
    rows: list[list[Any]] = []
    for number in range(1, count + 1):
        order = rng.choice(orders)
        ratio = rng.choice([0.0, 0.25, 0.5, 0.75, 1.0, 1.0, 1.0, 1.0])
        receivable = order["sales_amount"]
        received = round(receivable * ratio, 2)
        term = rng.choice([30, 45, 60, 90])
        payment_date = order["order_date"] + timedelta(days=rng.randint(0, term + 15))
        if ratio == 0:
            status = "未回款"
        elif ratio < 1:
            status = "逾期" if rng.random() < 0.3 else "部分回款"
        else:
            status = "已结清"
        deposit = round(received * rng.choice([0.0, 0.0, 0.0, 0.05, 0.10]), 2)
        fee = round(received * rng.choice([0.0, 0.0, 0.0, 0.001, 0.002]), 2)
        net_received = round(received - deposit - fee, 2)
        rows.append(
            [
                f"PAY-{month:02d}-{number:05d}",
                order["order_id"],
                order["customer_code"],
                order["customer_name"],
                order["region"],
                payment_date,
                term,
                receivable,
                received,
                max(0, round(receivable - received, 2)),
                rng.choice(PAYMENT_METHODS),
                f"{rng.choice(BANKS)} · {rng.choice(CHANNEL_LABELS)}",
                status,
                order["salesperson"],
                rng.choice(FINANCE_PEOPLE),
                rng.choice(DOC_STATUSES),
                deposit,
                fee,
                net_received,
                rng.choice(REMARK_PAYMENTS),
            ]
        )
    return rows


def build_inventory(rng: random.Random, count: int, month: int) -> list[list[Any]]:
    products = [
        {"code": row[0], "name": row[1], "category": row[2], "cost": row[4]}
        for row in PRODUCTS
    ]
    stock_date = date(YEAR, month, calendar.monthrange(YEAR, month)[1])
    rows: list[list[Any]] = []
    for number in range(1, count + 1):
        warehouse_code, warehouse_name, warehouse_region = rng.choice(WAREHOUSES)
        product = rng.choice(products)
        quantity = rng.randint(0, 1800)
        unit_cost = round(product["cost"] * rng.uniform(0.95, 1.05), 2)
        inventory_value = round(quantity * unit_cost, 2)
        safety_stock = rng.choice([60, 80, 100, 120, 150, 200])
        if quantity == 0:
            stock_status = "缺货"
        elif quantity < safety_stock:
            stock_status = "低库存"
        elif quantity > safety_stock * 5:
            stock_status = "积压"
        else:
            stock_status = "正常"
        occupied = rng.randint(0, quantity) if quantity else 0
        last_in = stock_date - timedelta(days=rng.randint(0, 160))
        last_out = stock_date - timedelta(days=rng.randint(0, 100))
        rows.append(
            [
                stock_date,
                warehouse_code,
                warehouse_name,
                warehouse_region,
                product["code"],
                product["name"],
                product["category"],
                SUPPLIER_BY_CATEGORY[product["category"]],
                f"LOT{YEAR}{month:02d}-{number:04d}",
                quantity,
                unit_cost,
                inventory_value,
                rng.randint(1, 420),
                safety_stock,
                stock_status,
                occupied,
                max(0, quantity - occupied),
                last_in,
                last_out,
                rng.choice(REMARK_INVENTORY),
            ]
        )
    return rows


def write_sheet(
    workbook: xlsxwriter.Workbook,
    name: str,
    headers: list[str],
    rows: list[list[Any]],
    widths: list[int],
    formulas: dict[int, str],
    date_cols: set[int],
    money_cols: set[int],
    percent_cols: set[int],
    int_cols: set[int],
    tab_color: str,
    formats: dict[str, xlsxwriter.format.Format],
) -> None:
    sheet = workbook.add_worksheet(name)
    sheet.set_tab_color(tab_color)
    sheet.set_zoom(90)
    sheet.freeze_panes(1, 0)
    sheet.set_row(0, 30)
    sheet.write_row(0, 0, headers, formats["header"])
    sheet.autofilter(0, 0, len(rows), len(headers) - 1)
    for col, width in enumerate(widths):
        sheet.set_column(col, col, width)

    for row_zero, values in enumerate(rows, start=1):
        excel_row = row_zero + 1
        for col, value in enumerate(values):
            if col in formulas:
                sheet.write_formula(
                    row_zero,
                    col,
                    formulas[col].format(row=excel_row),
                    formats["formula_money"] if col in money_cols else None,
                    value,
                )
            elif col in date_cols:
                sheet.write_datetime(row_zero, col, value, formats["date"])
            elif col in money_cols:
                sheet.write_number(row_zero, col, value, formats["money"])
            elif col in percent_cols:
                sheet.write_number(row_zero, col, value, formats["percent"])
            elif col in int_cols:
                sheet.write_number(row_zero, col, value, formats["integer"])
            elif isinstance(value, str):
                if value:
                    sheet.write_string(row_zero, col, value)
            elif isinstance(value, (int, float)):
                sheet.write_number(row_zero, col, value)


def build_formats(workbook: xlsxwriter.Workbook) -> dict[str, xlsxwriter.format.Format]:
    header = workbook.add_format(
        {
            "bold": True,
            "font_color": "#FFFFFF",
            "bg_color": "#0D8C60",
            "align": "center",
            "valign": "vcenter",
            "text_wrap": True,
            "border": 1,
            "border_color": "#0D8C60",
            "font_name": "Microsoft YaHei",
            "font_size": 10,
        }
    )
    date_format = workbook.add_format({"num_format": "yyyy-mm-dd", "align": "center"})
    money = workbook.add_format({"num_format": "#,##0.00"})
    formula_money = workbook.add_format({"num_format": "#,##0.00", "bg_color": "#F0F8F3"})
    percent = workbook.add_format({"num_format": "0%"})
    integer = workbook.add_format({"num_format": "#,##0"})
    return {
        "header": header,
        "date": date_format,
        "money": money,
        "formula_money": formula_money,
        "percent": percent,
        "integer": integer,
    }


SALES_FORMULAS = {
    16: "=ROUND(N{row}*O{row}*(1-P{row}),2)",
    18: "=ROUND(Q{row}-R{row},2)",
}
PAYMENT_FORMULAS = {
    9: "=MAX(0,H{row}-I{row})",
    18: "=ROUND(I{row}-Q{row}-R{row},2)",
}
INVENTORY_FORMULAS = {
    11: "=ROUND(J{row}*K{row},2)",
    16: "=MAX(0,J{row}-P{row})",
}


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for old_file in OUT_DIR.glob("*.xlsx"):
        old_file.unlink()

    summary_rows: list[dict[str, Any]] = []
    output_files: list[Path] = []
    for index, month in enumerate(MONTHS):
        shift = ROW_SHIFTS[index]
        row_counts = [2000 + shift - 80, 2000 + shift, 2000 + shift + 80]
        rng = random.Random(20250000 + month * 97)
        customers = make_customers(rng, month)
        sales_rows, orders = build_sales(rng, row_counts[0] - 1, month, customers)
        payment_rows = build_payments(rng, row_counts[1] - 1, month, orders)
        inventory_rows = build_inventory(rng, row_counts[2] - 1, month)
        for rows, expected in zip((sales_rows, payment_rows, inventory_rows), row_counts):
            assert len(rows) + 1 == expected, (len(rows), expected)

        filename = f"SheetPocket示例_{YEAR}年{month:02d}月_经营数据.xlsx"
        path = OUT_DIR / filename
        workbook = xlsxwriter.Workbook(str(path), {"strings_to_numbers": False, "strings_to_formulas": False})
        workbook.set_properties(
            {
                "title": f"SheetPocket 示例数据 · {YEAR}年{month:02d}月经营数据",
                "subject": "10 个多子表 Excel 测试数据",
                "author": "SheetPocket",
                "company": "SheetPocket",
                "comments": "每本工作簿包含销售明细、回款明细、库存明细三个子表。",
            }
        )
        formats = build_formats(workbook)
        write_sheet(
            workbook,
            "销售明细",
            SALES_HEADERS,
            sales_rows,
            SALES_WIDTHS,
            SALES_FORMULAS,
            {1},
            {14, 16, 17, 18},
            {15},
            {13},
            "#0D8C60",
            formats,
        )
        write_sheet(
            workbook,
            "回款明细",
            PAYMENT_HEADERS,
            payment_rows,
            PAYMENT_WIDTHS,
            PAYMENT_FORMULAS,
            {5},
            {7, 8, 9, 16, 17, 18},
            set(),
            {6},
            "#29837F",
            formats,
        )
        write_sheet(
            workbook,
            "库存明细",
            INVENTORY_HEADERS,
            inventory_rows,
            INVENTORY_WIDTHS,
            INVENTORY_FORMULAS,
            {0, 17, 18},
            {10, 11},
            set(),
            {9, 12, 13, 15, 16},
            "#6B8F3A",
            formats,
        )
        workbook.close()
        output_files.append(path)
        summary_rows.append(
            {
                "month": month,
                "file": filename,
                "rows": row_counts,
                "bytes": path.stat().st_size,
            }
        )
        print(
            f"{filename}: 销售明细 {row_counts[0]:,} 行 / 回款明细 {row_counts[1]:,} 行 / "
            f"库存明细 {row_counts[2]:,} 行，{path.stat().st_size / 1024 / 1024:.1f} MB"
        )

    average_rows = sum(sum(row["rows"]) for row in summary_rows) / (len(summary_rows) * 3)
    total_rows = sum(sum(row["rows"]) for row in summary_rows)
    lines = [
        "# SheetPocket 示例数据说明",
        "",
        "位置：`sample-data/10个多表工作簿/`",
        "",
        "- 10 个 `.xlsx` 工作簿，全部为 3 个子表：销售明细、回款明细、库存明细。",
        "- 每个子表正好 20 列；含表头平均 2,000 行（数据区平均 1,999 行）。",
        f"- 30 张子表合计 {total_rows:,} 行、{total_rows * 20:,} 个单元格；行数范围 1,860–2,140。",
        "- 带冻结表头、自动筛选、合理列宽、日期/百分比/金额格式和公式（销售额、毛利、未回款、净回款、库存金额、可用数量）。",
        "- 使用固定随机种子生成，可随时运行 `scripts/generate-large-samples.py` 重建。",
        "",
        "| 工作簿 | 销售明细 | 回款明细 | 库存明细 | 文件大小 |",
        "| --- | ---: | ---: | ---: | ---: |",
    ]
    for row in summary_rows:
        lines.append(
            f"| {row['file']} | {row['rows'][0]:,} | {row['rows'][1]:,} | {row['rows'][2]:,} | "
            f"{row['bytes'] / 1024 / 1024:.1f} MB |"
        )
    lines += [
        "",
        f"平均：每张子表 **{average_rows:,.0f} 行**，全部子表共 **{len(summary_rows) * 3} 张**。",
    ]
    README.write_text("\n".join(lines) + "\n", encoding="utf-8")

    with zipfile.ZipFile(ARCHIVE, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for path in output_files:
            archive.write(path, arcname=path.name)
    print(f"Average rows per sheet: {average_rows:.2f}; zip: {ARCHIVE} ({ARCHIVE.stat().st_size / 1024 / 1024:.1f} MB)")


if __name__ == "__main__":
    main()
