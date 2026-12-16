# 이슈 142 BoxBox 규칙 승인

최신 main `d7b25a7`에 #160의 승인 범위 내 기존 변경을 옮긴 격리 후보를 공식 BoxBox 0.2.9 source check로 검사했다. 구문은 세 파일 모두 유효하다. 미정렬 93개는 정확한 파일·규칙 27쌍이다. 다른 파일에서 승인된 기존 규칙의 새 적용 범위는 21쌍이며, 새 규칙은 6쌍이다.

사용자가 목록의 정확한 27쌍을 승인했다. 세 후보 파일의 SHA-256과 정확한 규칙 키에만 적용한다. 표의 줄은 승인 검토 당시 후보의 위치다. 신규 규칙의 양성·반례는 공식 검사에서 확인했다. 실제 적용은 토큰·주석·행·들여쓰기 보존 및 같은 명령의 두 번째 실행에서 쓰기 없음이 확인된 그룹만 수용한다.

| 파일 | 후보 그룹 | 기존 범위 없는 그룹 | 파일·규칙 쌍 |
| --- | ---: | ---: | ---: |
| `src/native-session.ts` | 87 | 7 | 21 |
| `src/report-judge.ts` | 2 | 0 | 2 |
| `src/native-side-question.ts` | 4 | 0 | 4 |

## `src/native-session.ts`

소스 SHA-256 `09cf7e9fb8f17318156946ac3f48d4527fe32b412cb6742db019aa7f11ffd0fa`

- 기존 규칙의 적용 파일 추가 · 2개 · 34–43, 66–69행 · `v1|typescript|InterfaceDeclaration|interface-members|colon>semicolon`
- 새 규칙 · 1개 · 49–54행 · `v1|typescript|InterfaceDeclaration|method-signature|open-paren>close-paren>colon`
- 기존 규칙의 적용 파일 추가 · 2개 · 74–75, 627–628행 · `v1|typescript|Block|declaration-values|equals>semicolon`
- 기존 규칙의 적용 파일 추가 · 7개 · 77–93, 103–112, 114–129, 138–142, 413–414, 468–471, 1365–1368행 · `v1|typescript|Block|declaration-extended-equals|colon>equals>semicolon`
- 새 규칙 · 2개 · 95–96, 1517–1519행 · `v1|typescript|Block|declaration-values|colon>equals>semicolon`
- 기존 규칙의 적용 파일 추가 · 1개 · 98–101행 · `v1|typescript|TypeLiteral|type-members|colon>semicolon`
- 기존 규칙의 적용 파일 추가 · 10개 · 135–136, 448–449, 579–580, 602–606, 672–673, 724–725, 1033–1034, 1093–1094, 1160–1161, 1521–1523행 · `v1|typescript|Block|declaration-extended-equals|equals>semicolon`
- 기존 규칙의 적용 파일 추가 · 3개 · 150–156, 1420–1421, 1610–1611행 · `v1|typescript|Block|declaration-equals|colon>equals>semicolon`
- 기존 규칙의 적용 파일 추가 · 25개 · 219–220, 242–243, 246–247, 394–395, 408–410, 508–509, 521–525, 616–622, 711–713, 744–746, 758–759, 797–799, 837–838, 935–937, 981–984, 994–998, 1000–1001, 1017–1021, 1206–1207, 1442–1443, 1599–1602, 1605–1607, 1616–1617, 1715–1716, 1718–1719행 · `v1|typescript|Block|declaration-equals|equals>semicolon`
- 새 규칙 · 1개 · 221–241행 · `v1|typescript|Block|if-headers-braced|if-close-paren>if-open-brace`
- 기존 규칙의 적용 파일 추가 · 4개 · 262–263, 310–312, 318–319, 460–461행 · `v1|typescript|Block|declaration-equals|equals>call-open-paren>call-close-paren>semicolon`
- 기존 규칙의 적용 파일 추가 · 1개 · 276–282행 · `v1|typescript|ObjectLiteralExpression|object-properties|property-colon>property-colon{i}>property-comma>property-value{i}>property-comma{i}`
- 새 규칙 · 1개 · 284–287행 · `v1|typescript|ObjectLiteralExpression|object-properties|property-comma`
- 기존 규칙의 적용 파일 추가 · 4개 · 291–293, 841–843, 1526–1534, 1725–1727행 · `v1|typescript|ObjectLiteralExpression|object-properties|property-colon>property-comma`
- 기존 규칙의 적용 파일 추가 · 12개 · 344–346, 730–733, 858–860, 870–872, 1059–1061, 1065–1068, 1074–1077, 1196–1198, 1203–1205, 1270–1272, 1342–1344, 1764–1767행 · `v1|typescript|Block|assignments|equals>semicolon`
- 기존 규칙의 적용 파일 추가 · 6개 · 373–374, 376–377, 633–635, 659–661, 675–677, 1331–1334행 · `v1|typescript|Block|declaration-call-envelope|equals>call-member-dot>call-envelope-open>call-envelope-close>semicolon`
- 기존 규칙의 적용 파일 추가 · 1개 · 600–607행 · `v1|typescript|Block|return-guards|guard-return`
- 기존 규칙의 적용 파일 추가 · 1개 · 708–710행 · `v1|typescript|Block|if-headers-return|if-close-paren>if-return`
- 새 규칙 · 1개 · 1505–1507행 · `v1|typescript|Block|declaration-call-envelope|equals>call-member-dot>call-envelope-open>semicolon`
- 새 규칙 · 1개 · 1535–1566행 · `v1|typescript|ObjectLiteralExpression|object-properties|property-colon`
- 기존 규칙의 적용 파일 추가 · 1개 · 1589–1592행 · `v1|typescript|Block|declaration-call-envelope|equals>call-envelope-open>call-envelope-close>semicolon`

## `src/report-judge.ts`

소스 SHA-256 `3a0aa16e0dc03be3e2ba54f204702ac8ad1d2225a03ad84e0b680fa05f57b231`

- 기존 규칙의 적용 파일 추가 · 1개 · 241–243행 · `v1|typescript|InterfaceDeclaration|interface-members|colon>semicolon`
- 기존 규칙의 적용 파일 추가 · 1개 · 259–263행 · `v1|typescript|ObjectLiteralExpression|registration|colon>value>comma`

## `src/native-side-question.ts`

소스 SHA-256 `a632a91f88ded5bcad8e5d5988fe082b6f56ce62113ca61c087fcd91a381eddf`

- 기존 규칙의 적용 파일 추가 · 1개 · 26–28행 · `v1|typescript|ObjectLiteralExpression|object-properties|property-colon>property-comma`
- 기존 규칙의 적용 파일 추가 · 1개 · 32–34행 · `v1|typescript|Block|declaration-equals|colon>equals>semicolon`
- 기존 규칙의 적용 파일 추가 · 1개 · 41–42행 · `v1|typescript|Block|declaration-equals|equals>semicolon`
- 기존 규칙의 적용 파일 추가 · 1개 · 61–62행 · `v1|typescript|Block|declaration-values|equals>semicolon`

## 신규 규칙의 합성 검증 예시

### `v1|typescript|InterfaceDeclaration|method-signature|open-paren>close-paren>colon`

정렬 전

```typescript
interface Ports {
  open(name: string): void;
  closeLonger(code: number, cause: Error): boolean;
  move(): string;
}
```

정렬 후

```typescript
interface Ports {
  open       (name: string              ): void;
  closeLonger(code: number, cause: Error): boolean;
  move       (                          ): string;
}
```

공식 검사는 전후 같은 키에서 FIXABLE과 PASS를 각각 반환했다. 토큰·주석·행·들여쓰기가 일치한다.

### `v1|typescript|Block|declaration-values|colon>equals>semicolon`

정렬 전

```typescript
function local() {
  let first: Box<number> = null;
  let nextLonger: { value: string | null; count: number } | null = null;
  return [first, nextLonger];
}
```

정렬 후

```typescript
function local() {
  let first      : Box<number>                                    = null ;
  let nextLonger : { value: string | null; count: number } | null = null ;
  return [first, nextLonger];
}
```

공식 검사는 전후 같은 키에서 FIXABLE과 PASS를 각각 반환했다. 토큰·주석·행·들여쓰기가 일치한다.

### `v1|typescript|Block|if-headers-braced|if-close-paren>if-open-brace`

정렬 전

```typescript
function decide(mode: number) {
  if (mode === 1) {
    return "one";
  }
  if (mode === 20000) {
    return "large";
  }
  if (mode === 3) {
    return "three";
  }
  return "other";
}
```

정렬 후

```typescript
function decide(mode: number) {
  if (mode === 1    ) {
    return "one";
  }
  if (mode === 20000) {
    return "large";
  }
  if (mode === 3    ) {
    return "three";
  }
  return "other";
}
```

공식 검사는 전후 같은 키에서 FIXABLE과 PASS를 각각 반환했다. 토큰·주석·행·들여쓰기가 일치한다.

### `v1|typescript|ObjectLiteralExpression|object-properties|property-comma`

정렬 전

```typescript
const settings = {
  first,
  longerSelection,
  end,
};
```

정렬 후

```typescript
const settings = {
  first           ,
  longerSelection ,
  end             ,
};
```

공식 검사는 전후 같은 키에서 FIXABLE과 PASS를 각각 반환했다. 토큰·주석·행·들여쓰기가 일치한다.

### `v1|typescript|Block|declaration-call-envelope|equals>call-member-dot>call-envelope-open>semicolon`

정렬 전

```typescript
function run() {
  const a = text.trim();
  const requestLonger = api.send();
  const trace = diagnostics.forStep(identifier, () => current());
  return [a, requestLonger, trace];
}
```

정렬 후

```typescript
function run() {
  const a             = text       .trim   ()                            ;
  const requestLonger = api        .send   ()                            ;
  const trace         = diagnostics.forStep(identifier, () => current()) ;
  return [a, requestLonger, trace];
}
```

공식 검사는 전후 같은 키에서 FIXABLE과 PASS를 각각 반환했다. 토큰·주석·행·들여쓰기가 일치한다.

### `v1|typescript|ObjectLiteralExpression|object-properties|property-colon`

정렬 전

```typescript
const hooks = {
  valid: (input) => {
    return ready(input);
  },
  hasLonger: (value) => {
    return value != null;
  },
  beforeStart: () => {
    initialize();
  }
};
```

정렬 후

```typescript
const hooks = {
  valid       : (input) => {
    return ready(input);
  },
  hasLonger   : (value) => {
    return value != null;
  },
  beforeStart : () => {
    initialize();
  }
};
```

공식 검사는 전후 같은 키에서 FIXABLE과 PASS를 각각 반환했다. 토큰·주석·행·들여쓰기가 일치한다.

### 공통 반례

```typescript
interface Counter {
  first: boolean;
  secondLonger: number;
  third: string;
}
```

공식 검사에서 새 여섯 키와 다른 인터페이스 필드 키로 검출됐다.
