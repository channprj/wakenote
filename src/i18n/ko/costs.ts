/** The Cloud usage page and the amounts it shares with Settings. */
export const costs = {
  // Amounts and dates
  "Choose a valid start and end date.":
    "시작일과 종료일을 올바르게 골라 주세요.",
  "Start date must be on or before end date.":
    "시작일은 종료일과 같거나 앞서야 해요.",
  "Choose a range of up to two years (732 days).":
    "기간은 2년(732일) 이내로 골라 주세요.",
  "Not priced": "가격 없음",
  "{count} min": "{count}분",
  "{count}m": "{count}분",
  "{hours}h": "{hours}시간",
  "{hours}h {minutes}m": "{hours}시간 {minutes}분",
  "{count} request": "요청 {count}건",
  "{count} requests": "요청 {count}건",
  "{period} includes {cost} for {count} Soniox request, estimated from audio length.":
    "{period} 금액에는 음성 길이로 추정한 Soniox 요청 {count}건의 비용 {cost}도 들어 있어요.",
  "{period} includes {cost} for {count} Soniox requests, estimated from audio length.":
    "{period} 금액에는 음성 길이로 추정한 Soniox 요청 {count}건의 비용 {cost}도 들어 있어요.",
  "Includes {cost} for {count} Soniox request, estimated from audio length.":
    "음성 길이로 추정한 Soniox 요청 {count}건의 비용 {cost}도 들어 있어요.",
  "Includes {cost} for {count} Soniox requests, estimated from audio length.":
    "음성 길이로 추정한 Soniox 요청 {count}건의 비용 {cost}도 들어 있어요.",
  "This week": "이번 주",
  "This month": "이번 달",
  "Could not load the usage recorded on this Mac. Try again.":
    "이 Mac에 기록한 사용량을 불러오지 못했어요. 다시 시도해 주세요.",
  "New usage will not appear by itself. Refresh to see the latest.":
    "새 사용량이 자동으로 나타나지 않아요. 새로 고침해서 최신 내용을 확인해 주세요.",

  // Filters
  "Last 90 days": "최근 90일",
  "Last year": "최근 1년",
  "Custom dates": "직접 선택",
  Day: "일",
  Week: "주",
  Month: "월",
  "Start date": "시작일",
  "End date": "종료일",
  "All of {provider}": "{provider} 전체",
  "Group usage by": "사용량 묶는 단위",
  "Estimate options": "예상 비용 옵션",
  "Include Soniox reference estimates": "Soniox 참고 추정치 포함",
  "Soniox does not report prices. This estimates them from audio length and its published rates: about ${async} per hour for recordings and ${realtime} for live audio.":
    "Soniox는 가격을 알려 주지 않아서 음성 길이와 공개 요금으로 추정해요. 시간당 요금은 녹음이 약 ${async}, 실시간 음성이 약 ${realtime} 기준이에요.",

  // Chart
  Cost: "비용",
  "Running total": "누적 비용",
  "Estimated cost by provider": "제공업체별 예상 비용",
  "Audio transcribed": "전사한 오디오",
  "Chart shows": "차트 항목",
  "No prices in this period": "이 기간에는 가격 정보가 없어요",
  "Usage is recorded, but these requests came without a price. Choose Audio to compare usage.":
    "사용 기록은 있지만 요청에 가격이 없었어요. 사용량을 비교하려면 오디오를 골라 주세요.",
  "{title} chart. Use the arrow keys to read each value.":
    "{title} 차트. 화살표 키로 값을 하나씩 읽어 보세요.",

  // Tables
  "+ {count} without a price": "+ 가격 없는 요청 {count}건",
  "By model": "모델별",
  "Usage by model": "모델별 사용량",
  Requests: "요청",
  "Per audio hour": "오디오 1시간당",
  "Estimated cost": "예상 비용",
  "{count} at reference rates": "참고 요금 적용 {count}건",
  "Daily values": "일별 수치",
  "Weekly values": "주별 수치",
  "Monthly values": "월별 수치",
  "{count} period, newest first": "기간 {count}개, 최신순",
  "{count} periods, newest first": "기간 {count}개, 최신순",
  "Newer periods": "더 최근 기간",
  "Older periods": "더 오래된 기간",

  // The page
  "Refreshing usage": "사용량 새로 고치는 중",
  "Refresh usage": "사용량 새로 고침",
  "Usage is not up to date": "최신 사용량이 아니에요",
  "These are the last loaded records.": "마지막으로 불러온 기록이에요.",
  "Loading usage…": "사용량 불러오는 중…",
  "No usage loaded": "불러온 사용량이 없어요",
  "The records on this Mac could not be read.":
    "이 Mac의 기록을 읽지 못했어요.",
  "No cloud usage in this period": "이 기간에는 클라우드 사용량이 없어요",
  "Choose a longer period or all models.":
    "기간을 늘리거나 모든 모델을 골라 주세요.",
  "Transcriptions made by a cloud model appear here. Models on this Mac cost nothing.":
    "클라우드 모델로 전사하면 여기에 표시돼요. 이 Mac의 모델은 비용이 들지 않아요.",
  "Reset filters": "필터 되돌리기",
  "This Mac keeps the latest {limit} records. Usage before {date} may be missing.":
    "이 Mac은 최근 기록 {limit}개만 보관해요. {date} 이전 사용량은 빠졌을 수 있어요.",
  "Totals for the period": "기간 합계",
  "With a price": "가격이 있는 비율",
  "{count} request came without a price, so the real cost is higher.":
    "요청 {count}건에 가격이 없어서 실제 비용은 더 높아요.",
  "{count} requests came without a price, so the real cost is higher.":
    "요청 {count}건에 가격이 없어서 실제 비용은 더 높아요.",

  // About the estimates
  "About these numbers": "수치 안내",
  "Only usage WakeNote recorded on this Mac counts. Check the provider's billing page for the final charge.":
    "WakeNote가 이 Mac에 기록한 사용량만 계산해요. 최종 요금은 제공업체의 청구 페이지에서 확인해 주세요.",
  "Failed requests that left no record, and other apps, are not included. A meeting counts on the day it was last saved.":
    "기록을 남기지 않은 실패 요청과 다른 앱의 사용량은 빠져요. 회의는 마지막으로 저장한 날짜에 포함돼요.",
  "A request without a price is not free. The price per audio hour appears only when every request of a model has one.":
    "가격이 없는 요청이 무료라는 뜻은 아니에요. 오디오 1시간당 가격은 한 모델의 모든 요청에 가격이 있을 때만 표시돼요.",
  "Soniox bills by tokens. Its reference rates are hourly equivalents from soniox.com/pricing, checked on November 21, 2026, and the real charge can differ.":
    "Soniox는 토큰 단위로 청구해요. 참고 요금은 2026년 11월 21일에 확인한 soniox.com/pricing의 시간당 환산 값이라 실제 요금과 다를 수 있어요.",
  "Days follow this Mac's time zone, and weeks start on Monday. The first and last week or month can be partial.":
    "날짜는 이 Mac의 시간대를 따르고, 한 주는 월요일에 시작해요. 처음과 마지막의 주나 달은 일부만 포함될 수 있어요.",
  "{count} record saved, up to {limit}.":
    "기록 {count}개를 보관 중이며 최대 {limit}개까지예요.",
  "{count} records saved, up to {limit}.":
    "기록 {count}개를 보관 중이며 최대 {limit}개까지예요.",
  "The oldest is from {date}.": "가장 오래된 기록 날짜: {date}.",
};
