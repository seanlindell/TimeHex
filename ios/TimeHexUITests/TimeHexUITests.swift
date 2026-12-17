//
//  TimeHexUITests.swift
//  TimeHexUITests
//
//  Created by Sean Lindell on 7/11/26.
//

import XCTest

final class TimeHexUITests: XCTestCase {
    @MainActor
    func testBlankSignInExplainsRequiredFields() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments.append("-UITestSignedOut")
        app.launch()
        let signIn = app.buttons["Sign in"]
        XCTAssertTrue(signIn.waitForExistence(timeout: 10))
        signIn.tap()
        XCTAssertTrue(app.staticTexts["Enter your email and password."].waitForExistence(timeout: 5))
    }

    @MainActor
    func testLaunchPerformance() {
        // This measures how long it takes to launch your application.
        measure(metrics: [XCTApplicationLaunchMetric()]) {
            XCUIApplication().launch()
        }
    }
}
